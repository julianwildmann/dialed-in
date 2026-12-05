'use strict';

// ---------------------------------------------------------------------------
// Rezepte
// Ziel-Wassermengen sind als Anteil der Gesamtwassermenge hinterlegt, damit
// die Schritte mitskalieren, wenn Kaffeemenge oder Verhältnis geändert werden.
// ---------------------------------------------------------------------------
const RECIPES = [
  {
    id: 'v60-suesse',
    name: 'V60 – Fokus Süße (angelehnt an 4:6)',
    description: '20 g Kaffee, 300 g Wasser (1:15), 92 °C, mittelgrob. Kleine erste Aufgüsse betonen die Süße. Ziel-Durchlaufzeit ca. 3:30.',
    method: 'V60',
    dose: 20,
    ratio: 15,
    temp: 92,
    grindHint: 'Rezept empfiehlt: mittelgrob',
    targetTime: 210,
    steps: [
      { at: 0,   share: 50 / 300,  text: 'Bloom' },
      { at: 45,  share: 120 / 300, text: '2. Aufguss' },
      { at: 90,  share: 180 / 300, text: '3. Aufguss' },
      { at: 135, share: 240 / 300, text: '4. Aufguss' },
      { at: 180, share: 1,         text: '5. Aufguss' },
    ],
  },
];

const STORAGE_KEY = 'dialedIn.brews.v1';

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

function parseTime(str) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(str.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function loadBrews() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
  catch { return []; }
}

function saveBrews(brews) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(brews));
}

function showView(name) {
  for (const v of ['setup', 'timer', 'result', 'saved']) {
    $('view-' + v).hidden = v !== name;
  }
  window.scrollTo(0, 0);
}

// Aktuelle Brühung (nur im Speicher, bis sie gespeichert wird)
let brew = null;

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

function updateFilterVisibility() {
  $('filter-wrap').hidden = $('method').value === 'Aeropress';
}

function applyRecipe() {
  const r = currentRecipe();
  $('recipe-desc').textContent = r.description;
  $('method').value = r.method;
  $('dose').value = r.dose;
  $('ratio').value = r.ratio;
  $('temp').value = r.temp;
  $('grind-hint').textContent = r.grindHint;
  updateFilterVisibility();
  updateWater();
}

function initSetup() {
  for (const r of RECIPES) {
    const o = document.createElement('option');
    o.value = r.id;
    o.textContent = r.name;
    $('recipe').appendChild(o);
  }
  $('recipe').addEventListener('change', applyRecipe);
  $('method').addEventListener('change', updateFilterVisibility);
  $('dose').addEventListener('input', updateWater);
  $('ratio').addEventListener('input', updateWater);

  $('setup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const r = currentRecipe();
    const water = waterAmount();
    const method = $('method').value;
    brew = {
      id: Date.now().toString(36),
      createdAt: new Date().toISOString(),
      setup: {
        recipeId: r.id,
        recipeName: r.name,
        method,
        filter: method === 'Aeropress' ? '' : $('filter').value.trim(),
        bean: $('bean').value.trim(),
        dose: parseFloat($('dose').value),
        ratio: parseFloat($('ratio').value),
        water,
        grind: $('grind').value.trim(),
        temp: parseFloat($('temp').value),
      },
      steps: r.steps.map((s) => ({ at: s.at, target: Math.round(water * s.share), text: s.text })),
      targetTime: r.targetTime,
      result: null,
    };
    prepareTimer();
    showView('timer');
  });

  applyRecipe();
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
  $('timer-summary').textContent =
    `${s.method} · ${s.dose} g Kaffee · ${s.water} g Wasser (1:${s.ratio}) · ${s.temp} °C · Stufe ${s.grind}`;
  $('elapsed').textContent = '0:00';
  $('current-step').textContent = 'Bereit. Waage tarieren, dann Start.';
  $('btn-start').hidden = false;
  $('btn-stop').hidden = true;
  $('btn-back-setup').hidden = false;
  lastStepIdx = -1;
  renderSteps(-1);
}

function renderSteps(currentIdx) {
  const box = $('steps');
  box.innerHTML = '';
  brew.steps.forEach((st, i) => {
    const d = document.createElement('div');
    d.className = 'step' + (i === currentIdx ? ' current' : i < currentIdx ? ' done' : '');
    d.textContent = `${fmtTime(st.at)} – ${st.text}: auf ${st.target} g gießen`;
    box.appendChild(d);
  });
  const end = document.createElement('div');
  const finalIdx = brew.steps.length;
  end.className = 'step' + (currentIdx === finalIdx ? ' current' : '');
  end.textContent = `danach ablaufen lassen – Ziel ca. ${fmtTime(brew.targetTime)}`;
  box.appendChild(end);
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
  const idx = stepIndexAt(sec);
  if (idx !== lastStepIdx) {
    lastStepIdx = idx;
    renderSteps(idx);
    if (navigator.vibrate) navigator.vibrate(200);
  }
  if (idx < brew.steps.length) {
    const st = brew.steps[idx];
    const next = brew.steps[idx + 1];
    const nextTxt = next ? ` · nächster Schritt in ${fmtTime(next.at - sec + 1)}` : '';
    $('current-step').textContent = `Jetzt: auf ${st.target} g gießen${nextTxt}`;
  } else {
    $('current-step').textContent = `Ablaufen lassen. Stopp drücken, wenn durchgelaufen (Ziel ca. ${fmtTime(brew.targetTime)}).`;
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
    startTs = Date.now();
    $('btn-start').hidden = true;
    $('btn-back-setup').hidden = true;
    $('btn-stop').hidden = false;
    requestWakeLock();
    tick();
    tickHandle = setInterval(tick, 250);
  });

  $('btn-stop').addEventListener('click', () => {
    clearInterval(tickHandle);
    releaseWakeLock();
    const sec = Math.round((Date.now() - startTs) / 1000);
    brew.drawdownFromTimer = sec;
    prepareResult(sec);
    showView('result');
  });

  $('btn-back-setup').addEventListener('click', () => showView('setup'));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && tickHandle && !$('btn-stop').hidden) requestWakeLock();
  });
}

// ---------------------------------------------------------------------------
// Schritt 3: Ergebnis erfassen
// ---------------------------------------------------------------------------
function buildScales() {
  document.querySelectorAll('.scale').forEach((box) => {
    const name = box.dataset.name;
    const max = Number(box.dataset.max);
    for (let i = 1; i <= max; i++) {
      const l = document.createElement('label');
      l.innerHTML = `<input type="radio" name="${name}" value="${i}" required><span>${i}</span>`;
      box.appendChild(l);
    }
  });
}

function prepareResult(sec) {
  $('result-form').reset();
  $('drawdown').value = fmtTime(sec);
}

function radioValue(name) {
  const el = document.querySelector(`input[name="${name}"]:checked`);
  return el ? Number(el.value) : null;
}

function initResult() {
  buildScales();
  $('result-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const y = $('yield').value;
    brew.result = {
      drawdown: parseTime($('drawdown').value),
      yield: y === '' ? null : parseFloat(y),
      acidity: radioValue('acidity'),
      sweetness: radioValue('sweetness'),
      bitterness: radioValue('bitterness'),
      body: radioValue('body'),
      overall: radioValue('overall'),
      note: $('note').value.trim(),
    };
    const brews = loadBrews();
    brews.push(brew);
    saveBrews(brews);
    brew = null;
    renderBrewList();
    showView('saved');
  });

  $('btn-new').addEventListener('click', () => showView('setup'));
}

// ---------------------------------------------------------------------------
// Liste gespeicherter Brühungen (nur zur Kontrolle, dass gespeichert wurde)
// ---------------------------------------------------------------------------
function renderBrewList() {
  const brews = loadBrews();
  $('brew-count').textContent = brews.length;
  const box = $('brew-list');
  if (!brews.length) { box.textContent = 'Noch keine Brühung gespeichert.'; return; }
  const rows = brews.slice().reverse().map((b) => {
    const s = b.setup, r = b.result;
    const date = new Date(b.createdAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    const setup = `${s.method}${s.filter ? ' (' + s.filter + ')' : ''}, ${s.bean}, ${s.dose} g / ${s.water} g (1:${s.ratio}), Stufe ${s.grind}, ${s.temp} °C`;
    const res = `Zeit ${r.drawdown != null ? fmtTime(r.drawdown) : '–'}, Getränk ${r.yield ?? '–'} g, ` +
      `Säure ${r.acidity}, Süße ${r.sweetness}, Bitter ${r.bitterness}, Körper ${r.body}, Note ${r.overall}/10` +
      (r.note ? ` – ${r.note}` : '');
    return `<tr><td>${date}</td><td>${escapeHtml(setup)}<br>${escapeHtml(res)}</td></tr>`;
  });
  box.innerHTML = `<table>${rows.join('')}</table>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------------------
initSetup();
initTimer();
initResult();
renderBrewList();
