'use strict';

// ---------------------------------------------------------------------------
// Rezepte: liegen als einzelne Markdown-Dateien in recipes/<brühmethode>/ (Liste in recipes/index.md).
// Format siehe recipes/README.md. Die Ziel-Wassermengen werden als Anteil der
// Rezept-Wassermenge gespeichert, damit die Schritte mitskalieren, wenn
// Kaffeemenge oder Verhältnis im Setup geändert werden.
// ---------------------------------------------------------------------------
let RECIPES = [];

function toSec(t) {
  const m = String(t || '').trim().match(/^(\d+):(\d{1,2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

// Gewicht im Schritttext, z. B. "120 g" in "Pour to 120 g"
const GRAMS_RE = /(\d+(?:[.,]\d+)?)(\s*|\u00a0)g\b/;

// Schritttext mit umgerechneter Zielmenge (nur die Zahl ändert sich)
function scaledText(s, water) {
  if (s.share == null) return s.text;
  return s.text.replace(GRAMS_RE, (_, n, sp) => `${Math.round(water * s.share)}${sp}g`);
}

function parseRecipe(text, file) {
  const fm = text.replace(/\r/g, '').match(/^---\s*\n([\s\S]*?)\n---[^\n]*\n?/);
  if (!fm) throw new Error(`${file}: the block between --- lines is missing`);
  const meta = {};
  for (const line of fm[1].split('\n')) {
    const m = line.match(/^\s*([\w-]+)\s*:\s*(.*)$/);
    if (m) meta[m[1].toLowerCase()] = m[2].trim();
  }
  const num = (k) => {
    const v = parseFloat(String(meta[k] ?? '').replace(',', '.'));
    if (isNaN(v)) throw new Error(`${file}: "${k}" is missing or not a number`);
    return v;
  };
  // Ohne Temperatur im Rezept: 94 °C (nur Info; im Setup starten neue Brühungen bei 93 °C)
  const dose = num('dose'), ratio = num('ratio'), temp = meta.temp ? num('temp') : 94;
  const water = meta.water ? num('water') : Math.round(dose * ratio);
  const body = text.replace(/\r/g, '').slice(fm[0].length);
  const part = body.split(/^##\s*Steps\s*$/im)[1];
  if (part == null) throw new Error(`${file}: the "## Steps" section is missing`);
  const steps = [];
  for (const line of part.split('\n')) {
    if (/^#{1,6}\s/.test(line)) break; // nächste Überschrift beendet die Schritte
    const m = line.match(/^\s*[-*]\s+(.*)$/);
    if (!m) continue;
    // Zeit | Text, wie er im Timer steht | Hinweis (optional). Ein Gewicht im Text ("Pour to 120 g")
    // ist die Zielmenge; nur diese Zahl rechnet die App um, wenn Dose oder Ratio anders sind.
    const [t, act, note] = m[1].split('|').map((x) => x.trim());
    // Zeile ohne Zeit (z. B. "- Let drain (~3:30)"): zusätzliche Zeile unter dem Schritt darüber
    if (!/^\d+:\d{1,2}$/.test(t) && act === undefined) {
      if (!steps.length) throw new Error(`${file}: "${t}" needs a step with a time above it`);
      const prev = steps[steps.length - 1];
      prev.extra = prev.extra ? `${prev.extra} ${t}` : t;
      continue;
    }
    const at = toSec(t);
    if (isNaN(at) || !act) throw new Error(`${file}: step "${line.trim()}" could not be read`);
    const gm = act.match(GRAMS_RE);
    const grams = gm ? parseFloat(gm[1].replace(',', '.')) : NaN;
    steps.push({ at, share: isNaN(grams) ? null : grams / water, text: act, ...(note ? { note } : {}) });
  }
  if (!steps.length) throw new Error(`${file}: no steps found`);
  steps.sort((a, b) => a.at - b.at);
  const id = meta.id || file.split('/').pop().replace(/\.md$/, '');
  return {
    id,
    name: meta.name || id,
    description: meta.description || '',
    brewers: (meta.brewers || 'V60').split(',').map((b) => b.trim()).filter(Boolean),
    dose, ratio, temp,
    grindHint: meta.grind ? `Recipe suggests: ${meta.grind}` : '',
    targetTime: toSec(meta.time) || steps[steps.length - 1].at + 60,
    steps,
  };
}

async function fetchText(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} could not be loaded (${res.status})`);
  return res.text();
}

// Lädt alle in recipes/index.md gelisteten Dateien. Fehlerhafte Dateien werden
// übersprungen und gemeldet, die übrigen Rezepte bleiben nutzbar.
async function loadRecipes() {
  const index = await fetchText('recipes/index.md');
  const files = index.split('\n').map((l) => l.match(/^\s*[-*]\s+(\S+\.md)\s*$/)).filter(Boolean).map((m) => m[1]);
  const recipes = [], errors = [];
  // Alle Dateien gleichzeitig laden, Reihenfolge wie in index.md
  const texts = await Promise.allSettled(files.map((f) => fetchText('recipes/' + f)));
  texts.forEach((t, i) => {
    try {
      if (t.status === 'rejected') throw t.reason;
      recipes.push(parseRecipe(t.value, files[i]));
    } catch (e) { errors.push(e.message); }
  });
  const seen = new Set();
  for (const r of recipes) { if (seen.has(r.id)) errors.push(`Recipe id "${r.id}" is used twice`); seen.add(r.id); }
  return { recipes, errors };
}

// Anzeige eines Schritts; share: null bedeutet "kein Aufguss" (z. B. nur Swirl).
// Titel ohne Nummer ("Pour 2" → "Pour"), auch für ältere gespeicherte Brühungen.
function stepTitle(st) {
  return st.text.replace(/\s+\d+$/, '');
}

// Handlung mit Zielgewicht, z. B. "Pour to 120 g" (die Zeit steht im Timer separat)
function stepMain(st) {
  if (st.target == null) return stepTitle(st);
  // Endet die Handlung schon mit "at"/"to" (z. B. "Stop the shot at"), nur das Gewicht anhängen
  const t = stepTitle(st);
  return `${t}${/\s(at|to)$/i.test(t) ? '' : ' to'} ${st.target}\u00a0g`;
}

// Text eines Schritts für Großanzeige und Liste, aus EINER Quelle, damit oben und
// unten immer dasselbe steht. Der letzte Schritt bekommt "Let drain (~3:30)" in
// einer eigenen Zeile, z. B. "Stir gently once, then swirl." / "Let drain (~3:30)".
// Den Text ("Let drain") kann ein Rezept mit finish ändern; ältere Brühungen haben kein finish.
function stepView(st, i, n, targetTime, finish = 'Let drain') {
  const last = i === n - 1;
  // Neue Brühungen: Text und Abschlusszeile stehen wörtlich so in der Rezeptdatei
  // Zusatzzeile (z. B. "Let drain (~3:30)") steht als eigene Zeile ohne Zeit in den Schritten
  if (st.literal) return { main: st.text, note: st.note || '', drain: st.extra || (last ? finish || '' : '') };
  return {
    main: stepMain(st) + (last ? '.' : ''),
    note: st.note || '',
    drain: last && finish ? `${finish} (~${fmtTime(targetTime)})` : '',
  };
}

// Für Export/Protokoll als eine Zeile
function stepLabel(st, isLast, targetTime, finish) {
  const v = stepView(st, isLast ? 0 : -1, 1, targetTime, finish);
  return [v.main, v.note, v.drain].filter(Boolean).join(' ');
}

const STORAGE_KEY = 'dialedIn.brews.v1';

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

// Brühzeit einlesen: "3:30", "3.30", "3,30" oder nur Ziffern "330" (letzte zwei = Sekunden)
function parseTime(str) {
  const t = String(str).trim();
  let m = /^(\d{1,2})[:.,]([0-5]\d)$/.exec(t);
  if (!m) m = /^(\d{0,2}?)([0-5]\d)$/.exec(t);
  return m ? Number(m[1] || 0) * 60 + Number(m[2]) : null;
}

function loadBrews() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
  catch { return []; }
}

function saveBrews(brews) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(brews));
}

// ---------------------------------------------------------------------------
// Vertikale Navigation: Home → Step 1 → Step 2 → Step 3.
// Jeder Schritt ist ein ganzer Bildschirm. Nach unten wischen oder der Pfeil
// unten geht weiter, nach oben wischen oder der Pfeil oben geht zurück.
// Weiter geht es nur, wenn der Schritt fertig ist (z. B. Setup vollständig).
// ---------------------------------------------------------------------------
const VIEWS = ['home', 'setup', 'timer', 'result'];
let currentView = 'home';

function showView(name) {
  const dir = VIEWS.indexOf(name) >= VIEWS.indexOf(currentView) ? 'down' : 'up';
  for (const v of VIEWS) {
    const el = $('view-' + v);
    el.hidden = v !== name;
    el.classList.remove('enter-down', 'enter-up');
  }
  // Timer erscheint ohne Gleiten: der erste Schritt soll ruhig dastehen
  if (name !== currentView && name !== 'timer') {
    const el = $('view-' + name);
    void el.offsetWidth; // Animation neu starten
    el.classList.add('enter-' + dir);
  }
  currentView = name;
  window.scrollTo(0, 0);
  updateNav();
}

// Was die Pfeile (und das Wischen) im jeweiligen Schritt tun. null = gesperrt.
function navFor(view) {
  switch (view) {
    // Vorwärts geht es nur über den Hauptknopf bzw. die Kacheln, zurück per Hochwischen/Pfeil
    case 'home': return { up: null, down: null };
    case 'setup': return { up: { label: 'Home', go: goHome }, down: null };
    // Timer: weiter nur über Stop (sonst endet das Brühen aus Versehen), zurück mit Rückfrage
    case 'timer': return { up: { label: 'Setup', go: () => $('btn-back-setup').click() }, down: null };
    // Ergebnis: zurück würde die Brühung verwerfen, weiter nur über "Save brew"
    default: return { up: null, down: null };
  }
}

function updateNav() {
  const nav = navFor(currentView);
  $('nav-up').hidden = !nav.up;
  $('nav-down').hidden = !nav.down;
  if (nav.up) $('nav-up-label').textContent = nav.up.label;
  if (nav.down) $('nav-down-label').textContent = nav.down.label;
  document.body.classList.toggle('has-nav-down', !!nav.down);
  document.body.classList.toggle('has-bottom-action', ['setup', 'timer', 'result'].includes(currentView));
}

// Während getippt wird, den fixierten Hauptknopf ausblenden: iOS verschiebt fixierte
// Elemente beim Öffnen der Tastatur, das wirkt wie Flackern.
function initTypingState() {
  // Nur das Notizfeld: dort öffnet sich die Tastatur mitten auf der Seite. Beim Bohnennamen
  // bleibt der Knopf sichtbar, damit man direkt weiter kann.
  const isText = (el) => el && el.tagName === 'TEXTAREA';
  document.addEventListener('focusin', (e) => { if (isText(e.target)) document.body.classList.add('typing'); });
  document.addEventListener('focusout', () => {
    // Kurz warten: beim Wechsel zwischen zwei Feldern bleibt der Zustand bestehen
    setTimeout(() => { if (!isText(document.activeElement)) document.body.classList.remove('typing'); }, 50);
  });
}

function initNav() {
  initTypingState();
  $('nav-up').addEventListener('click', () => { const n = navFor(currentView).up; if (n) n.go(); });
  $('nav-down').addEventListener('click', () => { const n = navFor(currentView).down; if (n) n.go(); });
  // Wischen: nur am oberen/unteren Rand der Seite, nicht in Reglern, Listen oder Overlays
  let t0 = null;
  document.addEventListener('touchstart', (e) => {
    const target = e.target;
    if (e.touches.length !== 1 || target.closest('#sheet, .overlay, input[type=range], textarea, input:focus')) { t0 = null; return; }
    t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(),
      top: window.scrollY <= 0,
      bottom: window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!t0) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - t0.x, dy = t0.y - p.clientY;
    const quick = Date.now() - t0.t < 800;
    const start = t0;
    t0 = null;
    if (!quick || Math.abs(dy) < 70 || Math.abs(dy) < 2 * Math.abs(dx)) return;
    const nav = navFor(currentView);
    if (dy > 0 && start.bottom && nav.down) nav.down.go();
    else if (dy < 0 && start.top && nav.up) nav.up.go();
  }, { passive: true });
}

// Aktuelle Brühung (nur im Speicher, bis sie gespeichert wird)
let brew = null;
// Brühung, die gerade verfeinert wird (null bei neuer Brühung)
let refineParent = null;

// ---------------------------------------------------------------------------
// Schritt 1: Brühung anlegen
// ---------------------------------------------------------------------------
function currentRecipe() {
  return RECIPES.find((r) => r.id === $('recipe').value);
}

function waterAmount() {
  const dose = parseFloat($('dose').value);
  const ratio = parseFloat($('ratio').value);
  return dose > 0 && ratio > 0 ? Math.round(dose * ratio) : null;
}

function updateWater() {
  const w = waterAmount();
  $('water-out').textContent = w ?? '–';
}

// Brühgeräte ohne Filterpapier: dort wird kein Papier abgefragt oder gespeichert
const NO_PAPER = ['Aeropress', 'Espresso'];
// Gespeichert wird weiter "Aeropress" (ältere Brühungen, Rezeptdateien); angezeigt wird "AeroPress"
const brewerName = (m) => (m === 'Aeropress' ? 'AeroPress' : m);
// Rezeptname immer aktuell aus der Rezeptdatei (Namen können sich ändern), sonst der gespeicherte
const recipeLabel = (s) => { const r = RECIPES.find((x) => x.id === s.recipeId); return r ? r.name : s.recipeName; };
// Titel einer Brühung im Tagebuch: Bohne · Rezept
const brewTitle = (b) => `${(b.setup.bean || '').trim() || 'Bean'} · ${recipeLabel(b.setup)}`;
const usesPaper = (method) => !NO_PAPER.includes(method);

function updateFilterVisibility() {
  $('filter-wrap').hidden = !usesPaper($('method').value);
}

// Optionale Bohnen-Infos: Herkunftsländer (gängige Kaffee-Anbauländer)
const ORIGINS = ['Bolivia', 'Brazil', 'Burundi', 'China', 'Colombia', 'Costa Rica', 'DR Congo', 'Ecuador',
  'El Salvador', 'Ethiopia', 'Guatemala', 'Honduras', 'India', 'Indonesia', 'Jamaica', 'Kenya', 'Mexico',
  'Myanmar', 'Nicaragua', 'Panama', 'Papua New Guinea', 'Peru', 'Rwanda', 'Tanzania', 'Thailand', 'Uganda',
  'Vietnam', 'Yemen', 'Blend / multiple'];
const BEAN_INFO = ['origin', 'altitude', 'process', 'roast'];

function setBeanInfo(s) {
  for (const f of BEAN_INFO) $(f).value = (s && s[f]) || '';
  // Höhe ist eine Zahl (Keypad); ältere Einträge wie "1900 m" auf die Zahl kürzen
  $('altitude').value = String((s && s.altitude) || '').replace(/[^\d]/g, '');
}

// Name einer Brühung wird automatisch aus Bohne + Rezept gebildet.
function brewName() {
  return `${$('bean').value.trim() || 'Bean'} · ${currentRecipe().name}`;
}

// ---------------------------------------------------------------------------
// Papier: früher genutzte Werte im Dropdown, zuletzt genutzter ist
// vorausgewählt; "+ New …" blendet das Textfeld zum Eintippen ein.
// ---------------------------------------------------------------------------
const PICKERS = { filter: '+ New paper…' };
const NEW = '__new__';

function refreshPicker(field) {
  const sel = $(field + '-pick'), inp = $(field);
  const vals = [...new Set(loadBrews().reverse().map((b) => (b.setup[field] || '').trim()).filter(Boolean))];
  if (!vals.length) { sel.hidden = true; inp.hidden = false; return; }
  sel.innerHTML = vals.map((v) => `<option>${escapeHtml(v)}</option>`).join('') +
    `<option value="${NEW}">${escapeHtml(PICKERS[field])}</option>`;
  sel.hidden = false;
  sel.value = vals[0];
  inp.value = vals[0];
  inp.hidden = true;
}

function refreshPickers() {
  Object.keys(PICKERS).forEach(refreshPicker);
}

function initPickers() {
  for (const field of Object.keys(PICKERS)) {
    const sel = $(field + '-pick'), inp = $(field);
    sel.addEventListener('change', () => {
      if (sel.value === NEW) { inp.value = ''; inp.hidden = false; inp.focus(); }
      else { inp.value = sel.value; inp.hidden = true; }
    });
  }
}

// Nur Rezepte des gewählten Brühgeräts anbieten
function fillRecipeOptions() {
  const method = $('method').value;
  const list = RECIPES.filter((r) => r.brewers.includes(method));
  // Brühgerät ohne Rezept: auswählbar, aber Continue meldet, dass ein Rezept fehlt
  $('recipe').innerHTML = list.length
    ? list.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('')
    : '<option value="">No recipe yet</option>';
}

function applyRecipe() {
  const r = currentRecipe();
  if (!r) { $('grind-hint').textContent = ''; updateFilterVisibility(); updateWater(); return; }
  $('dose').value = r.dose;
  $('ratio').value = r.ratio;
  // Temperatur kommt nicht aus dem Rezept: neue Brühungen starten bei 93 °C, sonst bleibt der gesetzte Wert
  $('grind-hint').textContent = '· ' + r.grindHint.replace('Recipe suggests: ', '');
  updateFilterVisibility();
  updateWater();
}

function initSetup() {
  $('origin').innerHTML = '<option value="">–</option>' + ORIGINS.map((o) => `<option>${o}</option>`).join('');
  fillRecipeOptions();
  $('recipe').addEventListener('change', applyRecipe);
  $('method').addEventListener('change', () => { fillRecipeOptions(); applyRecipe(); updateFilterVisibility(); });
  // +/- Knöpfe: Wert um data-d ändern, innerhalb von min/max, ohne Rundungsfehler
  $('setup-form').addEventListener('click', (e) => {
    const btn = e.target.closest('.stepper button');
    if (!btn) return;
    const inp = $(btn.dataset.for);
    const d = Number(btn.dataset.d);
    let v = (parseFloat(inp.value) || 0) + d;
    if (inp.min !== '') v = Math.max(Number(inp.min), v);
    if (inp.max !== '') v = Math.min(Number(inp.max), v);
    inp.value = Math.round(v * 100) / 100;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('setup-form').addEventListener('input', markChanges);
  $('setup-form').addEventListener('change', markChanges);
  $('dose').addEventListener('input', updateWater);
  $('ratio').addEventListener('input', updateWater);

  $('setup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    // Eigene Prüfung, weil die Felder hinter der Rezeptkarte unsichtbar sind
    // Fehlende Werte: Hinweis direkt unter dem jeweiligen Feld
    setupErrors = new Set(REQUIRED.filter((id) => !isSet(id)));
    renderErrors();
    if (setupErrors.size) return;
    const r = currentRecipe();
    const water = waterAmount();
    const method = $('method').value;
    brew = {
      // Zeit + Zufall, damit IDs auch zwischen zwei Geräten eindeutig sind (wichtig für Import)
      id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      name: brewName(),
      createdAt: new Date().toISOString(),
      setup: {
        recipeId: r.id,
        recipeName: r.name,
        method,
        filter: usesPaper(method) ? $('filter').value.trim() : '',
        bean: $('bean').value.trim(),
        origin: $('origin').value,
        altitude: $('altitude').value.trim(),
        process: $('process').value,
        roast: $('roast').value,
        dose: parseFloat($('dose').value),
        ratio: parseFloat($('ratio').value),
        water,
        grind: $('grind').value.trim(),
        grindUnit: grindUnit(),
        temp: parseFloat($('temp').value),
      },
      steps: r.steps.map((s) => ({ at: s.at, target: s.share == null ? null : Math.round(water * s.share), text: scaledText(s, water), note: s.note || '', ...(s.extra ? { extra: s.extra } : {}), literal: true })),
      targetTime: r.targetTime,
      finish: '',
      result: null,
    };
    if (refineParent) {
      brew.refinedFrom = { id: refineParent.id, name: refineParent.name, createdAt: refineParent.createdAt };
      brew.changes = diffSetup(refineParent.setup, brew.setup);
    }
    prepareTimer();
    showView('timer');
  });

  initPickers();
  applyRecipe();
  refreshPickers();
}

// ---------------------------------------------------------------------------
// Rezeptkarte: das Setup als Chips. Antippen öffnet unten einen großen
// Regler (Zahl mit +/-, Auswahlliste oder Text). Die Werte landen in den
// unsichtbaren Formularfeldern, damit Refine, Diff und Speichern gleich bleiben.
// ---------------------------------------------------------------------------
const CHIPS = [
  { id: 'method', label: 'Brewer', kind: 'select', top: true },
  { id: 'recipe', label: 'Recipe', kind: 'select', top: true },
  // pre/unit: steht im Bottom Sheet vor bzw. hinter der großen Zahl
  { id: 'dose', label: 'Dose', kind: 'number', d: 1, unit: 'g', show: (v) => `${v} g` },
  { id: 'ratio', label: 'Ratio', kind: 'number', d: 1, pre: '1:', show: (v) => `1:${v}` },
  { id: 'grind', label: 'Grind size', kind: 'number', d: 1, show: (v) => v },
  { id: 'temp', label: 'Temperature', kind: 'number', d: 1, unit: '°C', show: (v) => `${v} °C` },
  { id: 'filter', label: 'Paper', kind: 'paper' },
];
// Mahlgrad: Klicks (Standard, 1–100 in 1er-Schritten) oder Zahl (0–30 in 0,1er-Schritten).
// Die Einheit wird mit jeder Brühung gespeichert; ältere Einträge ohne Einheit sind Klicks.
const GRIND_UNITS = {
  clicks: { label: 'Clicks', min: 1, max: 100, d: 1 },
  number: { label: 'Number', min: 0, max: 30, d: 0.1 },
};
const grindUnit = () => (GRIND_UNITS[$('grind-unit').value] ? $('grind-unit').value : 'clicks');
const unitOf = (s) => (s && GRIND_UNITS[s.grindUnit] ? s.grindUnit : 'clicks');
function fmtGrind(val, unit) {
  if (val == null || val === '') return '–';
  return unit === 'number' ? `${val} (number)` : `${val} clicks`;
}
function setGrindUnit(unit, clamp = true) {
  const u = GRIND_UNITS[unit] ? unit : 'clicks';
  const g = GRIND_UNITS[u];
  $('grind-unit').value = u;
  const inp = $('grind');
  inp.min = g.min; inp.max = g.max; inp.step = g.d;
  // Vorhandenen Wert in den neuen Bereich bringen
  const cur = parseFloat(inp.value);
  if (clamp && !isNaN(cur)) {
    let v = Math.min(g.max, Math.max(g.min, cur));
    v = u === 'clicks' ? Math.round(v) : Math.round(v * 10) / 10;
    inp.value = v;
  }
}

const CHIP_BY_ID = Object.fromEntries(CHIPS.map((c) => [c.id, c]));

function chipValue(c) {
  const el = $(c.id);
  if (c.kind === 'select') return el.value ? el.options[el.selectedIndex].text : '';
  const v = el.value.trim();
  return v && c.show ? c.show(v) : v;
}

// Pflichtwerte und Fehlerhinweise (erst nach "Continue", verschwinden sobald gesetzt)
const REQUIRED = ['bean', 'recipe', 'dose', 'ratio', 'grind', 'temp'];
let setupErrors = new Set();

function isSet(id) {
  if (id === 'recipe') return !!currentRecipe();
  return id === 'bean' ? !!$('bean').value.trim() : parseFloat($(id).value) >= 0;
}

function renderErrors() {
  for (const id of [...setupErrors]) if (isSet(id)) setupErrors.delete(id);
  $('err-bean').hidden = !setupErrors.has('bean');
  renderCard();
}

function renderCard() {
  const chip = (c) => {
    const v = chipValue(c);
    const cls = ['chip', $(c.id).classList.contains('changed') ? 'changed' : ''].join(' ');
    const err = !setupErrors.has(c.id) ? '' : c.id === 'recipe' ? '<p class="caption err">No recipe for this brewer yet.</p>'
      : `<p class="caption err">Please set ${escapeHtml(c.label.toLowerCase())}.</p>`;
    return `<div class="chip-wrap ${c.cls || ''}"><button type="button" class="${cls}" data-chip="${c.id}"><span class="cl">${escapeHtml(c.id === 'ratio' ? `Ratio · ${waterAmount() ?? '–'} g water` : c.label)}</span><span class="cv">${escapeHtml(v || (c.small ? '+' : c.kind === 'number' ? 'set' : '–'))}</span></button>${err}</div>`;
  };
  // Nur neu aufbauen, wenn sich etwas geändert hat: sonst geht ein Tap verloren,
  // wenn das Bohnen-Feld beim Antippen eines Chips den Fokus verliert.
  const set = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };
  set($('card-top'), CHIPS.filter((c) => c.top).map(chip).join(''));
  set($('card'), CHIPS.filter((c) => !c.small && !c.top && !(c.id === 'filter' && $('filter-wrap').hidden)).map(chip).join(''));
}

let sheetChip = null;

// Wert ins echte Feld schreiben und dieselben Events auslösen wie bei einer Eingabe
function setField(id, value, type = 'input') {
  $(id).value = value;
  $(id).dispatchEvent(new Event(type, { bubbles: true }));
}

function openSheet(id) {
  const c = CHIP_BY_ID[id];
  sheetChip = c;
  $('sheet-label').textContent = c.label;
  const body = $('sheet-body');
  if (c.kind === 'number') {
    // Unter dem Wert: Wassermenge (Ratio) bzw. Empfehlung des Rezepts (Mahlgrad)
    const r = currentRecipe();
    const rec = id === 'grind' && r ? `<p class="sheet-sub">${escapeHtml(r.grindHint.replace('Recipe suggests:', 'Recipe suggestion:'))}</p>` : '';
    const seg = id === 'grind' ? '<div class="seg" role="group" aria-label="Grind unit">' + Object.entries(GRIND_UNITS).map(([k, g]) =>
      `<button type="button" data-unit="${k}" class="${k === grindUnit() ? 'sel' : ''}">${g.label}</button>`).join('') + '</div>' : '';
    // Einheit neben der großen Zahl (g, °C); Ratio als "1:X", der Stepper ändert nur X
    const pre = c.pre ? `<span class="pre">${escapeHtml(c.pre)}</span>` : '';
    const unit = c.unit ? `<span class="unit">${escapeHtml(c.unit)}</span>` : '';
    body.innerHTML = seg + `<div class="sheet-num"><button type="button" data-step="-1" aria-label="less">−</button>` +
      `<div class="sheet-mid"><div class="num-line">${pre}<input id="sheet-num" type="number" inputmode="decimal" value="${escapeHtml($(id).value)}">${unit}</div>` +
      (id === 'ratio' ? `<p class="sheet-sub" id="sheet-extra">${waterAmount() ?? '–'} g water</p>` : '') +
      rec +
      `</div><button type="button" data-step="1" aria-label="more">+</button></div>`;
  } else if (id === 'origin') {
    // Lange Liste: nach Anfangsbuchstaben gruppiert, A–Z-Leiste am Rand springt zum Buchstaben
    const opts = [...$(id).options];
    const groups = new Map();
    for (const o of opts) {
      const k = o.value ? o.text[0].toUpperCase() : '–';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(o);
    }
    body.innerHTML = '<div class="az-wrap"><div class="sheet-opts" id="az-list">' + [...groups].map(([k, os]) =>
      `<p class="az-head" id="az-${escapeHtml(k)}">${escapeHtml(k)}</p>` + os.map((o) =>
        `<button type="button" data-val="${escapeHtml(o.value)}" class="${o.value === $(id).value ? 'sel' : ''}">${escapeHtml(o.text)}</button>`).join('')).join('') +
      '</div><div class="az-index">' + [...groups.keys()].filter((k) => k !== '–').map((k) =>
        `<button type="button" data-az="${escapeHtml(k)}">${escapeHtml(k)}</button>`).join('') + '</div></div>';
  } else if (id === 'method') {
    // Brewer: 4 Kacheln in einer Reihe, Icon der Zubereitungsart, Name klein unten
    body.innerHTML = '<div class="sheet-opts brewers">' + [...$(id).options].map((o) =>
      `<button type="button" data-val="${escapeHtml(o.value)}" class="${o.value === $(id).value ? 'sel' : ''}">${brewerIcon(o.value)}` +
      `<span class="brewer-label">${escapeHtml(o.text)}</span></button>`).join('') + '</div>';
  } else if (c.kind === 'select') {
    body.innerHTML = '<div class="sheet-opts">' + [...$(id).options].map((o) =>
      `<button type="button" data-val="${escapeHtml(o.value)}" class="${o.value === $(id).value ? 'sel' : ''}">${escapeHtml(o.text)}</button>`).join('') + '</div>';
  } else if (c.kind === 'paper') {
    const prev = [...$('filter-pick').options].filter((o) => o.value !== NEW && !$('filter-pick').hidden).map((o) => o.value);
    body.innerHTML = '<div class="sheet-opts">' + prev.map((v) =>
      `<button type="button" data-val="${escapeHtml(v)}" class="${v === $('filter').value ? 'sel' : ''}">${escapeHtml(v)}</button>`).join('') + '</div>' +
      `<input id="sheet-text" type="text" placeholder="${prev.length ? 'or type a new paper' : 'e.g. Hario tabbed'}" value="${prev.includes($('filter').value) ? '' : escapeHtml($('filter').value)}">`;
  } else {
    // Höhe: Zahlen-Keypad statt Tastatur
    body.innerHTML = `<div class="sheet-num"><input id="sheet-text" type="number" inputmode="numeric" min="0" step="1" placeholder="e.g. 1900" value="${escapeHtml($(id).value)}"><span class="unit">m</span></div>`;
  }
  // Auswahllisten schließen beim Antippen einer Option, daher dort kein "Done"
  $('sheet').hidden = false;
  fitNum();
}

// Zahlenfeld im Sheet so breit wie die Zahl, damit Einheit bzw. "1:" direkt daneben stehen.
// Beim Mahlgrad (ohne Einheit) bleibt das Feld volle Breite.
function fitNum() {
  const inp = $('sheet-num');
  if (!inp || !inp.closest('.num-line') || !(sheetChip && (sheetChip.pre || sheetChip.unit))) return;
  // Breite der Zahl in der Schrift des Felds messen
  const cs = getComputedStyle(inp);
  const ctx = (fitNum.ctx ||= document.createElement('canvas').getContext('2d'));
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const w = ctx.measureText(String(inp.value || '0')).width;
  inp.style.width = Math.ceil(w + 4) + 'px';
}

// Hand gezeichnete Icons der Zubereitungsarten, im Stil des New-Bean-Beutels (nur Konturen)
const BREWER_ICONS = {
  // V60: Kegel mit Rippen und Henkel auf einem kleinen Fuß
  'V60': `
    <path d="M7 16 Q30 19 53 14" stroke-width="2.6"/>
    <path d="M11 17 L25 42 Q30 43.5 35 42 L49 16" stroke-width="2"/>
    <path d="M21 24 L27 38 M30 25 L30 39 M39 24 L33 38" stroke-width="1"/>
    <path d="M48 20 Q57 20 56 28 Q55 34 44 34" stroke-width="1.8"/>
    <path d="M18 47 Q30 49 42 46" stroke-width="2.2"/>
    <path d="M24 43 L24 47 M36 43 L36 47" stroke-width="1.4"/>`,
  // V60 Switch: Kegel auf dem Switch-Unterteil mit Ring und seitlichem Hebel
  'V60 Switch': `
    <path d="M10 8 Q30 10.5 50 6.5" stroke-width="2.4"/>
    <path d="M13.5 9 L25.5 28 Q30 29.2 34.5 28 L46.5 8.5" stroke-width="1.9"/>
    <path d="M22 14 L27 25 M30 15 L30 26 M38 14 L33 25" stroke-width="1"/>
    <path d="M45.5 12 Q53 12 52.5 18.5 Q52 23 42.5 23.5" stroke-width="1.6"/>
    <path d="M16 30 Q30 32 44 29.5 L44 34.5 Q30 36.5 16 35 Z" stroke-width="1.6"/>
    <path d="M19 35.5 L21 53 Q30 55 39 53 L41 35.5" stroke-width="1.9"/>
    <path d="M41 40.5 Q48 39.5 48 42.5 Q48 45.5 40.5 45.5" stroke-width="1.5"/>
    <path d="M22 47 Q30 48.5 38 46.5" stroke-width="1"/>`,
  // AeroPress: Stempel, Kammer mit Kragen und Skala, Kappe
  'Aeropress': `
    <path d="M20 5 Q30 6 40 5 L40 9 Q30 10 20 9 Z" stroke-width="1.7"/>
    <path d="M22.5 9.5 L22.5 22 M37.5 9.5 L37.5 22" stroke-width="1.7"/>
    <path d="M13 22 Q30 24 47 21.5 L47 25.5 Q30 27.5 13 26 Z" stroke-width="1.8"/>
    <path d="M17 26.5 L17 48 Q30 50 43 48 L43 26.5" stroke-width="2"/>
    <path d="M22 32 L27 32 M22 37 L27 37 M22 42 L27 42" stroke-width="1"/>
    <path d="M15.5 48 L15.5 52 Q30 54.5 44.5 52 L44.5 48" stroke-width="1.8"/>
    <path d="M24 56 Q30 57 36 56" stroke-width="1.2"/>`,
  // Espresso: Siebträgermaschine mit Brühgruppe, Siebträger, Tasse und Tropfschale
  'Espresso': `
    <path d="M7 9 Q30 7.5 53 9 L53 21 Q30 22.5 7 21 Z" stroke-width="2"/>
    <circle cx="16" cy="15" r="3" stroke-width="1.3"/>
    <path d="M16 15 L17.5 13.5" stroke-width="1"/>
    <path d="M44 14 L47 14" stroke-width="1.4"/>
    <path d="M9 21.5 L9 51 M51 21.5 L51 51" stroke-width="2"/>
    <path d="M24 22 L25 26 Q30 27 35 26 L36 22" stroke-width="1.6"/>
    <path d="M23 26.5 Q30 28 37 26.5 L36 30 Q30 31 24 30 Z" stroke-width="1.5"/>
    <path d="M36.5 28 L48 30.5" stroke-width="2.2"/>
    <path d="M28.5 32 L28.5 35 M31.5 32 L31.5 35" stroke-width="1"/>
    <path d="M24.5 38 L25.5 47 Q30 48.5 34.5 47 L35.5 38 Z" stroke-width="1.5"/>
    <path d="M35.3 40 Q38.5 40 38 43 Q37.5 45.5 34.8 45" stroke-width="1.2"/>
    <path d="M6 51 Q30 53 54 51 L54 55 Q30 57 6 55 Z" stroke-width="1.8"/>`,
};

function brewerIcon(method) {
  const paths = BREWER_ICONS[method];
  if (!paths) return '';
  return `<svg class="brewer-icon" viewBox="0 0 60 60" aria-hidden="true"><g filter="url(#ink-icon)" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`;
}

function closeSheet() {
  $('sheet').hidden = true;
  sheetChip = null;
  markChanges();
}

// Sheet nach unten ziehen schließt es (wie in nativen Apps). Gezogen wird am Griff bzw.
// an der Kopfzeile, damit Listen, Slider und Felder im Sheet normal bedienbar bleiben.
function initSheetDrag() {
  const panel = document.querySelector('#sheet .sheet-panel');
  let drag = null;
  panel.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const y = e.touches[0].clientY, top = panel.getBoundingClientRect().top;
    if (y - top > 64 || e.target.closest('input, button, textarea, select')) return; // nur Kopfbereich
    drag = { y0: y, t0: Date.now(), dy: 0 };
    panel.style.transition = 'none';
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (!drag) return;
    drag.dy = Math.max(0, e.touches[0].clientY - drag.y0);
    panel.style.transform = `translateY(${drag.dy}px)`;
    e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!drag) return;
    const { dy, t0 } = drag;
    drag = null;
    const fast = dy > 30 && dy / Math.max(1, Date.now() - t0) > 0.5;
    panel.style.transition = 'transform .2s ease-out';
    if (dy > panel.offsetHeight * 0.25 || dy > 120 || fast) {
      panel.style.transform = 'translateY(100%)';
      setTimeout(() => { closeSheet(); panel.style.transition = ''; panel.style.transform = ''; }, 200);
    } else {
      panel.style.transform = '';
    }
  };
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
}

function initCard() {
  initSheetDrag();
  for (const id of ['card-top', 'card']) $(id).addEventListener('click', (e) => { const b = e.target.closest('[data-chip]'); if (b) openSheet(b.dataset.chip); });
  // Enter in einem Feld des Sheets schließt es ebenfalls
  $('sheet-body').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closeSheet(); } });
  // Tippen auf den abgedunkelten Bereich schließt den Regler
  $('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
  $('sheet-body').addEventListener('click', (e) => {
    const c = sheetChip;
    if (!c) return;
    const unitBtn = e.target.closest('[data-unit]');
    if (unitBtn) {
      setGrindUnit(unitBtn.dataset.unit);
      for (const b of $('sheet-body').querySelectorAll('[data-unit]')) b.classList.toggle('sel', b === unitBtn);
      $('sheet-num').value = $('grind').value;
      fitNum();
      markChanges();
      return;
    }
    const step = e.target.closest('[data-step]');
    if (step) {
      const inp = $(c.id);
      const d = c.id === 'grind' ? GRIND_UNITS[grindUnit()].d : c.d;
      const cur = parseFloat(inp.value), dir = Number(step.dataset.step);
      // Leeres Feld: beim Mahlgrad mit dem kleinsten Wert beginnen
      if (isNaN(cur) && c.id === 'grind') { setField(c.id, GRIND_UNITS[grindUnit()].min); $('sheet-num').value = inp.value; fitNum(); return; }
      // Ganze Schritte rasten auf ganze Zahlen ein (16.67 + 1 → 17)
      let v = Number.isInteger(d) ? (dir > 0 ? Math.floor(cur || 0) + d : Math.ceil(cur || 0) - d) : (cur || 0) + dir * d;
      if (inp.min !== '') v = Math.max(Number(inp.min), v);
      if (inp.max !== '') v = Math.min(Number(inp.max), v);
      v = Math.round(v * 100) / 100;
      setField(c.id, v);
      $('sheet-num').value = v;
      fitNum();
      if ($('sheet-extra')) $('sheet-extra').textContent = `${waterAmount() ?? '–'} g water`;
      return;
    }
    const az = e.target.closest('[data-az]');
    if (az) {
      const list = $('az-list'), head = $('az-' + az.dataset.az);
      list.scrollTop = head.offsetTop - list.offsetTop;
      return;
    }
    const opt = e.target.closest('[data-val]');
    if (opt) {
      if (c.kind === 'paper') { setPicker('filter', opt.dataset.val); markChanges(); }
      else setField(c.id, opt.dataset.val, 'change');
      closeSheet();
    }
  });
  $('sheet-body').addEventListener('input', (e) => {
    const c = sheetChip;
    if (!c) return;
    if (e.target.id === 'sheet-num') {
      setField(c.id, e.target.value);
      fitNum();
      if ($('sheet-extra')) $('sheet-extra').textContent = `${waterAmount() ?? '–'} g water`;
    } else if (e.target.id === 'sheet-text') {
      if (c.kind === 'paper') setPicker('filter', e.target.value.trim());
      else setField(c.id, e.target.value);
    }
  });
}

// ---------------------------------------------------------------------------
// Startseite: neue Brühung oder bestehende verfeinern
// ---------------------------------------------------------------------------
const DIFF_FIELDS = [
  ['recipeName', 'Recipe', ''],
  ['method', 'Brewer', ''],
  ['filter', 'Paper', ''],
  ['bean', 'Bean', ''],
  ['origin', 'Origin', ''],
  ['altitude', 'Altitude', ''],
  ['process', 'Processing', ''],
  ['roast', 'Roast', ''],
  ['dose', 'Dose', ' g'],
  ['ratio', 'Ratio', ''],
  ['grind', 'Grind size', ''],
  ['temp', 'Water temperature', ' °C'],
];

function diffSetup(before, after) {
  const show = (key, val, unit) => (val == null || val === '' ? '–' : (key === 'ratio' ? '1:' + val : key === 'method' ? brewerName(val) : val + unit));
  // Rezept: über die id vergleichen, damit ein umbenanntes Rezept nicht als Änderung gilt
  const changed = (key) => (key === 'recipeName' && before.recipeId && after.recipeId ? before.recipeId !== after.recipeId
    : String(before[key] ?? '') !== String(after[key] ?? '')) || (key === 'grind' && unitOf(before) !== unitOf(after));
  return DIFF_FIELDS
    .filter(([key]) => changed(key))
    .map(([key, label, unit]) => key === 'grind'
      ? `${label}: ${fmtGrind(before.grind, unitOf(before))} → ${fmtGrind(after.grind, unitOf(after))}`
      : key === 'recipeName' ? `${label}: ${recipeLabel(before) || '–'} → ${recipeLabel(after) || '–'}`
      : `${label}: ${show(key, before[key], unit)} → ${show(key, after[key], unit)}`);
}

// ---------------------------------------------------------------------------
// Refine: Felder, die sich gegenüber der letzten Brühung geändert haben,
// werden farbig markiert; darüber steht live, was geändert wurde.
// ---------------------------------------------------------------------------
const CHANGE_FIELDS = { recipe: 'recipeId', method: 'method', filter: 'filter', dose: 'dose', ratio: 'ratio',
  grind: 'grind', temp: 'temp', origin: 'origin', altitude: 'altitude', process: 'process', roast: 'roast' };

function formSetup() {
  const r = currentRecipe();
  return {
    recipeId: r ? r.id : '', recipeName: r ? r.name : '', method: $('method').value, bean: $('bean').value.trim(), filter: $('filter').value.trim(),
    origin: $('origin').value, altitude: $('altitude').value.trim(), process: $('process').value, roast: $('roast').value,
    dose: $('dose').value, ratio: $('ratio').value, grind: $('grind').value.trim(), grindUnit: grindUnit(), temp: $('temp').value,
  };
}

function sameValue(a, b) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb) && String(na) === String(a).trim() && String(nb) === String(b).trim()) return na === nb;
  return String(a ?? '').trim() === String(b ?? '').trim();
}

function markChanges() {
  const before = refineParent && refineParent.setup;
  const now = formSetup();
  for (const [id, key] of Object.entries(CHANGE_FIELDS)) {
    const changed = !!before && (!sameValue(before[key], now[key]) || (id === 'grind' && unitOf(before) !== unitOf(now)));
    $(id).classList.toggle('changed', changed);
    if (id === 'filter') $('filter-pick').classList.toggle('changed', changed);
  }
  renderErrors();
  if (!before) return;
  const diff = diffSetup(before, now);
  const n = diff.length;
  const msg = $('refine-changes');
  // Jede Änderung in einer eigenen Zeile; bei mehr als einer ein Hinweis im Stil der Fehlermeldungen
  msg.innerHTML = n === 0
    ? `<p class="text-light">${escapeHtml(lastBrewLine(refineParent))}</p>`
    : diff.map((d) => `<p class="chg">${escapeHtml(d)}</p>`).join('') +
      (n > 1 ? '<p class="caption err">Change only one variable per brew.</p>' : '');
}

// "Last brewed on 7 December. Overall rating: 3.75/5". Ältere Bewertungen auf der 10er-Skala
// werden auf die 5er-Skala umgerechnet (halbiert, auf 0,25 gerundet), z. B. 7/10 → 3.5/5.
function lastBrewLine(b) {
  const o = lastScaleValue(b.result, 'overall');
  return `Last brewed on ${fmtDay(b.createdAt)}.` + (o != null ? ` Overall rating: ${o}/5` : '');
}

function setPicker(field, value) {
  const sel = $(field + '-pick'), inp = $(field);
  const has = !sel.hidden && [...sel.options].some((o) => o.value === value);
  if (value && has) { sel.value = value; inp.hidden = true; }
  else if (!sel.hidden) { sel.value = NEW; inp.hidden = false; }
  inp.value = value || '';
}

const NEW_BREW_DEFAULTS = { grind: 1, temp: 93 };

function startNew() {
  refineParent = null;
  fillRecipeOptions();
  $('grind').value = '';
  setGrindUnit('clicks');
  applyRecipe();
  // Neue Brühung: 93 °C für alle Brühmethoden und Rezepte, Mahlgrad startet bei 1 Klick
  $('grind').value = NEW_BREW_DEFAULTS.grind;
  $('temp').value = NEW_BREW_DEFAULTS.temp;
  refreshPickers();
  $('bean').value = '';
  $('bean').readOnly = false;
  setBeanInfo(null);
  $('refine-info').hidden = true;
  $('refine-changes').hidden = true;
  currentBean = null;
  $('bean-diary').hidden = true;
  $('btn-bean-delete').hidden = true;
  $('bean-delete-confirm').hidden = true;
  setupErrors = new Set();
  markChanges();
  showView('setup');
}

function startRefine(id) {
  const parent = loadBrews().find((b) => b.id === id);
  if (!parent) return;
  const s = parent.setup;
  refineParent = parent;
  if ([...$('method').options].some((o) => o.value === s.method)) $('method').value = s.method;
  fillRecipeOptions();
  if ([...$('recipe').options].some((o) => o.value === s.recipeId)) $('recipe').value = s.recipeId;
  applyRecipe();
  $('dose').value = s.dose;
  $('ratio').value = s.ratio;
  $('temp').value = s.temp;
  $('grind').value = s.grind;
  setGrindUnit(unitOf(s), false);
  refreshPickers();
  setPicker('filter', s.filter);
  // Die Bohne bleibt beim Verfeinern fest: Protokolle gehören immer zu einer Bohne.
  $('bean').value = s.bean;
  $('bean').readOnly = true;
  setBeanInfo(s);
  updateFilterVisibility();
  updateWater();
  $('refine-info').textContent = `Refining your brew from ${fmtDay(parent.createdAt)}. Change one variable.`;
  $('refine-info').hidden = true;
  $('refine-changes').hidden = false;
  renderBeanExtras((s.bean || '').trim() || 'Unnamed bean');
  setupErrors = new Set();
  markChanges();
  showView('setup');
}

// ---------------------------------------------------------------------------
// Startseite und Bohnen-Seite
// ---------------------------------------------------------------------------
function brewsByBean() {
  // Map Bohne -> Brühungen (älteste zuerst), Bohnen sortiert nach letzter Nutzung
  const map = new Map();
  for (const b of loadBrews().reverse()) {
    const bean = (b.setup.bean || '').trim() || 'Unnamed bean';
    if (!map.has(bean)) map.set(bean, []);
    map.get(bean).unshift(b);
  }
  return map;
}

function beanBrews(bean) {
  return brewsByBean().get(bean) || [];
}

let currentBean = null;

function renderHome() {
  const grid = $('bean-grid');
  grid.querySelectorAll('[data-bean]').forEach((el) => el.remove());
  if (!brewsByBean().size) setHomeEditing(false);
  // Bis 3 Bohnen: nur so viele Spalten wie Bohnen (zentriert), sonst volles 3er-Grid von links
  grid.style.setProperty('--cols', Math.min(3, brewsByBean().size));
  grid.hidden = !brewsByBean().size;
  for (const bean of brewsByBean().keys()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tile bean';
    b.dataset.bean = bean;
    b.innerHTML = `<span class="tile-x" data-x="1" role="button" aria-label="Delete ${escapeHtml(bean)}">×</span><span class="tile-name">${escapeHtml(bean)}</span>`;
    grid.appendChild(b);
  }
  // Import vorerst auskommentiert (Wunsch Jules)
  // $('btn-import-empty').hidden = brewsByBean().size > 0;
  // Direkt anpassen (nicht erst im nächsten Frame), damit alle Kacheln fertig zusammen erscheinen
  fitTiles();
}

// Bohnennamen passend in die Kachel bringen: zuerst nur an Wortgrenzen umbrechen
// und notfalls kleiner schreiben; Silbentrennung nur, wenn ein Wort allein nicht passt.
function fitTiles() {
  for (const el of document.querySelectorAll('#bean-grid .tile-name')) {
    const tile = el.parentElement;
    if (!tile.clientHeight) continue;
    const maxH = tile.clientHeight - 16;
    const fits = () => el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= maxH;
    let done = false;
    for (const hyph of [false, true]) {
      for (const size of ['', 's', 'xs']) {
        el.className = 'tile-name' + (size ? ' ' + size : '') + (hyph ? ' hyph' : '');
        if (fits()) { done = true; break; }
      }
      if (done) break;
    }
  }
}

// Bearbeiten-Modus der Startseite: Bohnen wackeln und zeigen ein X zum Löschen
function setHomeEditing(on) {
  $('view-home').classList.toggle('editing', on);
}

// Rückfrage zum Löschen einer Bohne (Startseite und Setup)
let pendingDeleteBean = null;
function askDeleteBean(bean) {
  pendingDeleteBean = bean;
  const n = beanBrews(bean).length;
  $('bean-delete-text').textContent = `"${bean}" and its ${n} ${n === 1 ? 'brew' : 'brews'} will be removed. This cannot be undone.`;
  $('bean-delete-confirm').hidden = false;
}

// Lange drücken (ca. 0,5 s) auf eine Bohnen-Kachel startet den Bearbeiten-Modus
function initHomeEditing() {
  const grid = $('bean-grid');
  let press = null, suppressClick = false;
  const cancel = () => { if (press) clearTimeout(press.timer); press = null; };
  grid.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('[data-bean]');
    if (!t || $('view-home').classList.contains('editing')) return;
    cancel();
    press = { x: e.clientX, y: e.clientY };
    press.timer = setTimeout(() => {
      press = null;
      suppressClick = true;
      setHomeEditing(true);
      if (navigator.vibrate) navigator.vibrate(30);
    }, 500);
  });
  grid.addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel(); });
  grid.addEventListener('pointerup', cancel);
  grid.addEventListener('pointercancel', cancel);
  grid.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-bean]')) e.preventDefault(); });
  // Klicks abfangen, bevor sie eine Bohne öffnen
  grid.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; e.stopImmediatePropagation(); return; }
    if (!$('view-home').classList.contains('editing')) return;
    e.stopImmediatePropagation();
    const t = e.target.closest('[data-bean]');
    if (t && e.target.closest('[data-x]')) askDeleteBean(t.dataset.bean);
    else if (!t) setHomeEditing(false);
  }, true);
  // Tippen irgendwo außerhalb der Bohnen-Kacheln beendet den Modus
  document.addEventListener('click', (e) => {
    if (!$('view-home').classList.contains('editing') || e.target.closest('[data-bean], .overlay')) return;
    // Wie auf dem iPhone: der Tipp beendet nur den Modus und löst sonst nichts aus
    e.stopPropagation();
    e.preventDefault();
    setHomeEditing(false);
  }, true);
}

function goHome() {
  setHomeEditing(false);
  // $('import-msg').hidden = true; // Import vorerst auskommentiert
  renderHome();
  showView('home');
  fitTiles();
}

// Antippen einer Bohne: direkt ins Setup, vorbefüllt mit der letzten Brühung dieser Bohne
function openBean(bean) {
  const brews = beanBrews(bean);
  if (brews.length) startRefine(brews[brews.length - 1].id);
}

// Bestehende Bohne im Setup: Löschen-Icon und Tagebuch (startet zugeklappt)
function renderBeanExtras(bean) {
  currentBean = bean;
  $('bean-delete-confirm').hidden = true;
  $('btn-bean-delete').hidden = false;
  $('export-msg').hidden = true;
  const brews = beanBrews(bean);
  $('bean-diary').hidden = !brews.length;
  $('bean-log').hidden = true;
  $('btn-log-toggle').textContent = 'Show brew diary';
  const lines = (arr) => arr.map(escapeHtml).join('<br>');
  $('bean-brews').innerHTML = brews.slice().reverse().map((b) => {
    const d = detailLines(b);
    const id = escapeHtml(b.id);
    return `<div class="entry" data-entry="${id}"><p class="e-head">${escapeHtml(fmtDay(b.createdAt))} · ${escapeHtml(brewTitle(b))}</p>` +
      (d.refined.length ? `<p class="e-sub">${lines(d.refined)}</p>` : '') +
      `<p class="e-block">${lines(d.setup)}</p><p class="e-block">${lines(d.result)}</p>` +
      `<button type="button" class="btn-text e-del" data-del="${id}">Delete this brew</button>` +
      `<span data-confirm="${id}" hidden>Delete this brew? This cannot be undone. ` +
      `<button type="button" class="btn-text e-del" data-del-yes="${id}">Yes, delete</button><button type="button" class="btn-text e-del" data-del-no="${id}">Cancel</button></span></div>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Export / Import als Datei (zum Austausch zwischen Geräten, z. B. per AirDrop)
// ---------------------------------------------------------------------------
async function exportBean(bean) {
  const data = { app: 'dialed-in', version: 1, exportedAt: new Date().toISOString(), bean, brews: beanBrews(bean) };
  const slug = bean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bean';
  const name = `dialed-in-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const msg = $('export-msg');
  msg.hidden = false;
  // Handy: Teilen-Menü mit Datei, sonst normaler Download
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: `Dialed In – ${bean}` });
      msg.textContent = 'Shared.';
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') { msg.hidden = true; return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  msg.textContent = `Downloaded ${name}.`;
}

function isBrew(b) {
  return b && typeof b.id === 'string' && b.setup && typeof b.setup === 'object' && b.result && Array.isArray(b.steps);
}

async function importFile(file) {
  const msg = $('import-msg');
  msg.hidden = false;
  let incoming;
  try {
    const data = JSON.parse(await file.text());
    incoming = Array.isArray(data) ? data : data.brews;
    if (!Array.isArray(incoming)) throw new Error();
  } catch {
    msg.textContent = 'This file could not be read. Please choose a Dialed In export file.';
    return;
  }
  const brews = loadBrews();
  const known = new Set(brews.map((b) => b.id));
  const fresh = incoming.filter((b) => isBrew(b) && !known.has(b.id));
  const skipped = incoming.length - fresh.length;
  // Chronologisch einsortieren, damit "letzte Brühung" stimmt
  const merged = brews.concat(fresh).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  try { saveBrews(merged); } catch { msg.textContent = 'Saving failed: storage is not available in this browser.'; return; }
  renderHome();
  if (currentView === 'setup' && currentBean) { const m = msg; openBean(currentBean); m.hidden = false; }
  msg.textContent = `Imported ${fresh.length} new ${fresh.length === 1 ? 'brew' : 'brews'}` +
    (skipped ? ` (${skipped} skipped: already there or invalid).` : '.');
}

function initHome() {
  // Die Startseite steht sofort; Setup braucht die Rezepte, daher wartet ein sehr früher Tap kurz darauf
  $('btn-home-new').addEventListener('click', () => recipesReady.then(startNew));
  $('bean-grid').addEventListener('click', (e) => {
    const t = e.target.closest('[data-bean]');
    if (t) recipesReady.then(() => openBean(t.dataset.bean));
  });
  // Export vorerst auskommentiert (Wunsch Jules)
  // $('btn-bean-export').addEventListener('click', () => exportBean(currentBean));
  $('btn-log-toggle').addEventListener('click', () => {
    const show = $('bean-log').hidden;
    $('bean-log').hidden = !show;
    $('btn-log-toggle').textContent = show ? 'Hide brew diary' : 'Show brew diary';
    if (show) $('bean-log').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  initLongPressCopy();
  initHomeEditing();
  /* Import vorerst auskommentiert (Wunsch Jules). importFile() bleibt im Code.
  $('btn-import').addEventListener('click', () => $('import-file').click());
  $('btn-import-empty').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async () => {
    const file = $('import-file').files[0];
    $('import-file').value = '';
    if (file) importFile(file);
  });
  */

  // Einzelne Brühung löschen, mit Rückfrage direkt am Eintrag
  $('bean-brews').addEventListener('click', (e) => {
    const d = e.target.dataset || {};
    const box = e.target.closest('.entry');
    if (d.del) {
      e.target.hidden = true;
      box.querySelector('[data-confirm]').hidden = false;
    } else if (d.delNo) {
      box.querySelector('[data-confirm]').hidden = true;
      box.querySelector('[data-del]').hidden = false;
    } else if (d.delYes) {
      try { saveBrews(loadBrews().filter((b) => b.id !== d.delYes)); } catch { /* Speicher blockiert */ }
      // Setup neu auf die (jetzt) letzte Brühung der Bohne setzen, Tagebuch bleibt offen
      if (beanBrews(currentBean).length) { openBean(currentBean); $('btn-log-toggle').click(); }
      else goHome();
    }
  });
  $('btn-back-home').addEventListener('click', goHome);

  // Bohne löschen: entfernt alle Brühungen dieser Bohne, nach Rückfrage auf der Seite
  $('btn-bean-delete').addEventListener('click', () => askDeleteBean(currentBean));
  $('btn-bean-delete-no').addEventListener('click', () => { $('bean-delete-confirm').hidden = true; });
  $('btn-bean-delete-yes').addEventListener('click', () => {
    const key = (b) => (b.setup.bean || '').trim() || 'Unnamed bean';
    try { saveBrews(loadBrews().filter((b) => key(b) !== pendingDeleteBean)); } catch { /* Speicher blockiert */ }
    $('bean-delete-confirm').hidden = true;
    // Auf der Startseite bleibt der Bearbeiten-Modus an (solange es noch Bohnen gibt)
    if (currentView === 'home') { renderHome(); }
    else { currentBean = null; goHome(); }
    pendingDeleteBean = null;
  });
}

// ---------------------------------------------------------------------------
// Schritt 2: Rezept-Timer
// Zeit wird aus Date.now() berechnet, damit sie auch stimmt, wenn der Browser
// den Tab kurz pausiert.
// ---------------------------------------------------------------------------
let startTs = null;
let tickHandle = null;
let lastStepIdx = -1;
let wakeLock = null;

function prepareTimer() {
  const s = brew.setup;
  $('elapsed').textContent = '0:00';
  showNow(0, 0);
  $('btn-start').hidden = false;
  $('btn-stop').hidden = true;
  $('stop-confirm').hidden = true;
  lastStepIdx = -1;
  renderSteps(0);
}

function renderSteps(cur) {
  const box = $('steps');
  box.innerHTML = '';
  const n = brew.steps.length;
  brew.steps.forEach((st, i) => {
    const v = stepView(st, i, n, brew.targetTime, brew.finish);
    const d = document.createElement('div');
    d.className = 'step' + (i === cur ? ' current' : i < cur ? ' done' : '');
    d.innerHTML = `<span class="st-time">${fmtTime(st.at)}</span><span>${escapeHtml(v.main)}` +
      (v.drain ? `<br>${escapeHtml(v.drain)}` : '') + '</span>';
    box.appendChild(d);
  });
}

function stepIndexAt(sec) {
  // Index des laufenden Schritts; nach dem letzten Aufguss + 30 s gilt "ablaufen lassen".
  let idx = 0;
  brew.steps.forEach((st, i) => { if (sec >= st.at) idx = i; });
  const last = brew.steps[brew.steps.length - 1];
  if (sec >= last.at + 30) idx = brew.steps.length;
  return idx;
}

function tick() {
  const sec = (Date.now() - startTs) / 1000;
  $('elapsed').textContent = fmtTime(sec);
  // Angezeigter Schritt: in der Ablaufphase bleibt der letzte Schritt stehen
  const cur = Math.min(stepIndexAt(sec), brew.steps.length - 1);
  if (cur !== lastStepIdx) {
    if (lastStepIdx >= 0 && cur > lastStepIdx) {
      playGong();
      if (navigator.vibrate) navigator.vibrate(200);
      // Kurzes Pulsieren als Hinweis auf die neue Anweisung
      const box = $('now-box');
      box.classList.remove('pulse');
      void box.offsetWidth;
      box.classList.add('pulse');
    }
    lastStepIdx = cur;
    renderSteps(cur);
  }
  showNow(sec, cur);
}

// Großanzeige: aktueller Schritt, Zielmenge, Countdown zum nächsten Schritt.
// Vor dem Start (sec = 0) zeigt sie den ersten Schritt.
// Großanzeige: derselbe Schritt wie der markierte in der Liste (cur).
// Der letzte Schritt bleibt bis zum Stop stehen, inklusive "Let drain".
function showNow(sec, cur) {
  const steps = brew.steps, n = steps.length;
  const st = steps[cur];
  const v = stepView(st, cur, n, brew.targetTime, brew.finish);
  $('now-text').textContent = v.main;
  $('now-note').textContent = [v.note, v.drain].filter(Boolean).join(' · ');
  // Ladebalken: Zeit bis zum nächsten Schritt, beim letzten bis zur Zielzeit
  const from = st.at;
  const to = cur < n - 1 ? steps[cur + 1].at : Math.max(brew.targetTime, st.at + 1);
  const frac = Math.min(1, Math.max(0, (sec - from) / (to - from)));
  $('now-fill').style.width = (frac * 100).toFixed(1) + '%';
}

// ---------------------------------------------------------------------------
// Weicher Gong beim Beginn des nächsten Rezeptschritts. Wird mit der Web Audio
// API erzeugt (keine Audiodatei). iOS erlaubt Ton erst nach einem Tippen,
// deshalb wird der Audio-Kontext beim Tippen auf "Start" entsperrt.
// ---------------------------------------------------------------------------
let audioCtx = null;

function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { audioCtx = null; }
}

function playGong() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const out = audioCtx.createGain();
  // Gesamtlautstärke blendet über 3 s sanft aus
  out.gain.setValueAtTime(0.35, t);
  out.gain.linearRampToValueAtTime(0.0001, t + 3);
  out.connect(audioCtx.destination);
  // Grundton mit leicht unharmonischen Obertönen, weicher Anschlag
  const f = 262; // C4, etwas tiefer als vorher
  const partials = [[f, 1, 3], [f * 2.01, 0.5, 2.4], [f * 2.76, 0.32, 1.8], [f * 5.4, 0.14, 1.0]];
  for (const [freq, level, decay] of partials) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 3.05);
  }
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* nicht unterstützt oder abgelehnt – Timer läuft trotzdem */ }
}

function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

function initTimer() {
  $('btn-start').addEventListener('click', () => {
    unlockAudio();
    startTs = Date.now();
    $('btn-start').hidden = true;
    $('btn-stop').hidden = false;
    requestWakeLock();
    tick();
    tickHandle = setInterval(tick, 250);
  });

  // Stopp vor der Ablaufphase: erst nachfragen
  $('btn-stop').addEventListener('click', () => {
    const sec = (Date.now() - startTs) / 1000;
    if (stepIndexAt(sec) < brew.steps.length) { $('stop-confirm').hidden = false; return; }
    stopTimer();
  });
  $('btn-stop-yes').addEventListener('click', () => stopTimer());
  $('btn-stop-no').addEventListener('click', () => { $('stop-confirm').hidden = true; });

  const stopTimer = () => {
    $('stop-confirm').hidden = true;
    clearInterval(tickHandle);
    tickHandle = null;
    releaseWakeLock();
    $('cancel-confirm').hidden = true;
    const sec = Math.round((Date.now() - startTs) / 1000);
    brew.drawdownFromTimer = sec;
    prepareResult(sec);
    showView('result');
  };

  // Zurück: vor dem Start sofort, bei laufendem Timer erst nach Rückfrage.
  // Eingaben im Setup bleiben erhalten.
  const backToSetup = () => {
    clearInterval(tickHandle);
    tickHandle = null;
    releaseWakeLock();
    $('cancel-confirm').hidden = true;
    showView('setup');
  };
  $('btn-back-setup').addEventListener('click', () => {
    if (tickHandle) $('cancel-confirm').hidden = false;
    else backToSetup();
  });
  $('btn-cancel-yes').addEventListener('click', backToSetup);
  $('btn-cancel-no').addEventListener('click', () => { $('cancel-confirm').hidden = true; });

  // Seite schließen/neu laden (z. B. Wisch-Geste zurück) bei laufendem Timer: Browser fragt nach.
  window.addEventListener('beforeunload', (e) => {
    if (tickHandle) { e.preventDefault(); e.returnValue = ''; }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && tickHandle && !$('btn-stop').hidden) requestWakeLock();
  });
}

// ---------------------------------------------------------------------------
// Schritt 3: Ergebnis erfassen
// ---------------------------------------------------------------------------
// Bewertungen per Slider. Startwert: Mitte der Skala bzw. beim Refine das
// Ergebnis der letzten Brühung.
const SCALES = { overall: 5, acidity: 5, sweetness: 5, bitterness: 5, body: 5 };
// Overall lief früher von 1–10. Neue Einträge speichern overallMax: 5; ältere ohne
// das Feld bleiben unverändert und werden weiter als "x/10" angezeigt.
const overallMax = (r) => (r && r.overallMax) || 10;
const fmtOverall = (r) => (r && r.overall != null ? `${r.overall}/${overallMax(r)}` : '–');
// Wert der letzten Brühung auf der heutigen Skala (1–5, 0,25er-Schritte)
function lastScaleValue(last, name) {
  if (!last || last[name] == null) return null;
  if (name !== 'overall' || overallMax(last) === 5) return last[name];
  return Math.min(5, Math.max(1, Math.round(last.overall / 2 * 4) / 4));
}

function setScale(name, value) {
  $('r-' + name).value = value;
  $('o-' + name).textContent = value;
}

function initScales() {
  for (const name of Object.keys(SCALES)) {
    $('r-' + name).addEventListener('input', () => { $('o-' + name).textContent = $('r-' + name).value; markScale(name); });
  }
}

function prepareResult(sec) {
  $('result-form').reset();
  $('drawdown').value = fmtTime(sec);
  $('err-drawdown').hidden = true;
  $('note').hidden = true;
  const last = refineParent && refineParent.result;
  for (const [name, max] of Object.entries(SCALES)) {
    const prev = lastScaleValue(last, name);
    const v = prev != null ? prev : Math.ceil(max / 2);
    setScale(name, v);
    markScale(name);
  }
  $('result-last').hidden = !last;
}

// Beim Refine: Bewertung, die vom letzten Ergebnis abweicht, farbig markieren
function markScale(name) {
  const last = refineParent && refineParent.result;
  const prev = lastScaleValue(last, name);
  const changed = prev != null && Number($('r-' + name).value) !== prev;
  $('r-' + name).closest('.srow').classList.toggle('changed', changed);
}

function scaleValue(name) {
  return Number($('r-' + name).value);
}

function initResult() {
  // "Add notes" bleibt stehen; darunter klappt nur das Textfeld auf (leer wieder zu)
  $('btn-add-note').addEventListener('click', () => {
    const open = $('note').hidden || $('note').value.trim() !== '';
    $('note').hidden = !open;
    // Ohne Sprung fokussieren; das Feld erst nach dem Einblenden der Tastatur ruhig ins Bild holen
    if (open) {
      $('note').focus({ preventScroll: true });
      setTimeout(() => $('note').scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
    }
  });
  initScales();
  // Brühzeit beim Verlassen des Felds auf m:ss bringen
  $('drawdown').addEventListener('blur', () => {
    const sec = parseTime($('drawdown').value);
    if (sec != null) $('drawdown').value = fmtTime(sec);
    $('err-drawdown').hidden = sec != null;
  });
  $('result-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (parseTime($('drawdown').value) == null) { $('err-drawdown').hidden = false; return; }
    brew.result = {
      drawdown: parseTime($('drawdown').value),
      acidity: scaleValue('acidity'),
      sweetness: scaleValue('sweetness'),
      bitterness: scaleValue('bitterness'),
      body: scaleValue('body'),
      overall: scaleValue('overall'),
      overallMax: 5,
      note: $('note').value.trim(),
    };
    const brews = loadBrews();
    brews.push(brew);
    try { saveBrews(brews); } catch { /* Speicher blockiert */ }
    brew = null;
    // Später: kurze Animation als Bestätigung
    goHome();
  });
}

// ---------------------------------------------------------------------------
// Liste gespeicherter Brühungen (nur zur Kontrolle, dass gespeichert wurde)
// ---------------------------------------------------------------------------
function fmtDay(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}

// Detailzeilen einer Brühung, gemeinsam genutzt von Liste und Kopier-Protokoll
function setupLines(s) {
  const v = (x) => (x == null || x === '' ? '–' : x);
  return [
    `Bean: ${v(s.bean)}`,
    // Optionale Bohnen-Infos nur zeigen, wenn ausgefüllt
    ...[['origin', 'Origin'], ['altitude', 'Altitude'], ['process', 'Processing'], ['roast', 'Roast']]
      .filter(([k]) => s[k]).map(([k, l]) => `${l}: ${s[k]}`),
    `Brewer: ${brewerName(s.method)}`,
    `Recipe: ${recipeLabel(s)}`,
    ...(usesPaper(s.method) ? [`Paper: ${v(s.filter)}`] : []),
    `Dose: ${s.dose} g`,
    `Ratio: 1:${s.ratio}`,
    `Water: ${s.water} g`,
    `Grind size: ${fmtGrind(s.grind, unitOf(s))}`,
    `Water temperature: ${s.temp} °C`,
  ];
}

function detailLines(b) {
  const s = b.setup, r = b.result;
  const v = (x) => (x == null || x === '' ? '–' : x);
  const refined = b.refinedFrom ? [
    `Refined from: ${b.refinedFrom.name} (${fmtDay(b.refinedFrom.createdAt)})`,
    `Changed: ${b.changes && b.changes.length ? b.changes.join('; ') : 'nothing'}`,
  ] : [];
  return {
    refined,
    setup: setupLines(s),
    result: [
      `Total brew time: ${r.drawdown != null ? fmtTime(r.drawdown) : '–'}`,
      `Overall: ${fmtOverall(r)}`,
      `Acidity: ${v(r.acidity)}/5`,
      `Sweetness: ${v(r.sweetness)}/5`,
      `Bitterness: ${v(r.bitterness)}/5`,
      `Body: ${v(r.body)}/5`,
      `Notes: ${v(r.note)}`,
    ],
  };
}

// Protokolleintrag als Text (zum Kopieren)
function entryText(b) {
  const d = detailLines(b);
  return [`${fmtDay(b.createdAt)} · ${brewTitle(b)}`, ...d.refined, '', ...d.setup, '', ...d.result].join('\n');
}

function copyText(text) {
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* nicht unterstützt */ }
    ta.remove();
    return ok;
  };
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(() => true, fallback);
  }
  return Promise.resolve(fallback());
}

let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1600);
}

// Langes Drücken (ca. 0,5 s) auf einen Protokolleintrag kopiert ihn.
// Kopiert wird beim Loslassen, weil Browser das Kopieren nur direkt nach einer Geste erlauben.
function initLongPressCopy() {
  const box = $('bean-brews');
  let press = null;
  const cancel = () => { if (press) { clearTimeout(press.timer); press.el.classList.remove('pressing'); } press = null; };
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.entry');
    if (!el || e.target.closest('button')) return;
    cancel();
    press = { el, x: e.clientX, y: e.clientY, ready: false };
    press.timer = setTimeout(() => { if (press) { press.ready = true; el.classList.add('pressing'); if (navigator.vibrate) navigator.vibrate(30); } }, 500);
  });
  box.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel();
  });
  box.addEventListener('pointerup', () => {
    if (!press) return;
    const { el, ready } = press;
    cancel();
    if (!ready) return;
    const b = loadBrews().find((x) => String(x.id) === el.dataset.entry);
    if (!b) return;
    copyText(entryText(b)).then((ok) => toast(ok ? 'Copied' : 'Copy not possible'));
  });
  box.addEventListener('pointercancel', cancel);
  box.addEventListener('contextmenu', (e) => { if (e.target.closest('.entry')) e.preventDefault(); });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------------------
function showLoadError(lines) {
  const el = $('load-error');
  el.textContent = lines.join(' · ');
  el.hidden = false;
}

// Startseite sofort aus dem lokalen Speicher zeigen (alle Kacheln auf einmal);
// die Rezepte laden parallel, Setup und Timer werden danach eingerichtet.
let setRecipesReady;
const recipesReady = new Promise((resolve) => { setRecipesReady = resolve; });
initNav();
initHome();
renderHome();
updateNav();
loadRecipes().then(({ recipes, errors }) => {
  RECIPES = recipes;
  if (errors.length) { console.warn(errors); showLoadError(errors); }
  // Gründe der einzelnen Dateien mit anzeigen, sonst sieht man nur "No recipes found"
  if (!RECIPES.length) throw new Error('No recipes found' + (errors.length ? ` (${errors[0]}${errors.length > 1 ? ` and ${errors.length - 1} more` : ''})` : ''));
  initSetup();
  initCard();
  initTimer();
  initResult();
  setRecipesReady();
}).catch((e) => {
  showLoadError([`Recipes could not be loaded: ${e.message}. Open the app via a web server (e.g. GitHub Pages), not as a local file.`]);
});
