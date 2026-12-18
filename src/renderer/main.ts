import { Card, RANK_CHARS, SUITS, cardSpoken, makeCard } from '../core/cards';
import { compareProfiles, decide, handFacts } from '../core/decision';
import { equityKey, JobTracker } from '../core/jobs';
import { HistoryEntry, MAX_HISTORY, mergeHistory, Preferences } from '../core/persistence';
import { presetById, rangeCombos, RANGE_PRESETS } from '../core/ranges';
import { hashString } from '../core/rng';
import { defaultInput, SCENARIOS, scenarioInput } from '../core/scenarios';
import { PROFILE_ORDER, PROFILES } from '../core/strategy/profiles';
import { EquitySnapshot, HandInput, POSITIONS, PRECISION_SAMPLES, ProfileId, RangeId } from '../core/types';
import { effectiveRangeNotation, stageLabelFor, validateHand, ValidHand } from '../core/validation';
import type { MesaApi } from '../shared/api';
import { EngineClient } from './engine-client';
import { cardFace, esc, renderCompare, renderDecision, renderHistoryItem } from './view';

declare global {
  interface Window { mesa?: MesaApi }
}

// Sin preload (p. ej. abierto en un navegador) se usa almacenamiento local como respaldo.
const api: MesaApi = window.mesa ?? {
  loadHistory: async () => JSON.parse(localStorage.getItem('mesa-history') ?? '[]'),
  saveHistory: async (e) => (localStorage.setItem('mesa-history', JSON.stringify(e)), true),
  exportHistory: async () => null,
  importHistory: async () => null,
  loadPreferences: async () => ({ strategy: 'equilibrada', precision: 'normal', lastInput: null }),
  savePreferences: async () => true,
  appInfo: async () => ({ version: 'web', dataPath: 'localStorage' }),
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SLOT_NAMES = ['Tu carta 1', 'Tu carta 2', 'Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'];

// ---------- Estado ----------
let input: HandInput = defaultInput();
let active = 0;
let history: HistoryEntry[] = [];
const equityCache = new Map<string, EquitySnapshot>();
/** Equidad vigente para las cartas/rango/rivales actuales (null = hay que analizar). */
let current: { key: string; equity: EquitySnapshot } | null = null;
let resultVisible = false;
const tracker = new JobTracker();
const engine = new EngineClient();

const picked = (): (Card | null)[] => [...input.hero, ...input.board];
function setPicked(i: number, c: Card | null) {
  if (i < 2) input.hero[i] = c;
  else input.board[i - 2] = c;
}

// ---------- Construcción de la interfaz ----------
const slotButtons: HTMLButtonElement[] = [];
const deckButtons: HTMLButtonElement[] = [];

function buildSlots() {
  const containers = [$('heroSlots'), $('heroSlots'), $('flopSlots'), $('flopSlots'), $('flopSlots'), $('turnSlots'), $('riverSlots')];
  containers.forEach((box, i) => {
    const b = document.createElement('button');
    b.className = 'slot';
    b.dataset.slot = String(i);
    b.addEventListener('click', () => { active = i; drawCards(); });
    box.append(b);
    slotButtons.push(b);
  });
}

function buildDeck() {
  const deck = $('deck');
  for (let s = 0; s < 4; s++) {
    const label = document.createElement('span');
    label.className = `row-label s-${SUITS[s].id === 's' ? 'x' : SUITS[s].id}`;
    label.textContent = SUITS[s].symbol;
    label.title = SUITS[s].name;
    deck.append(label);
    for (let r = 12; r >= 0; r--) {
      const card = makeCard(r, s);
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = cardFace(card);
      b.setAttribute('aria-label', cardSpoken(card));
      b.dataset.card = String(card);
      b.addEventListener('click', () => placeCard(card));
      deck.append(b);
      deckButtons[card] = b;
    }
  }
}

function buildSelects() {
  const rivals = $<HTMLSelectElement>('rivals');
  for (let n = 1; n <= 8; n++) rivals.add(new Option(String(n), String(n)));
  const pos = $<HTMLSelectElement>('position');
  for (const p of POSITIONS) pos.add(new Option(p.label, p.id));
  const sc = $<HTMLSelectElement>('scenario');
  for (const s of SCENARIOS) {
    const o = new Option(s.name, s.id);
    o.title = s.description;
    sc.add(o);
  }
  const group = $('strategyGroup');
  PROFILE_ORDER.forEach((id, i) => {
    const l = document.createElement('label');
    l.title = `${PROFILES[id].summary} (Alt+${i + 1})`;
    l.innerHTML = `<input type="radio" name="strategy" value="${id}"><span>${esc(PROFILES[id].name)}</span>`;
    group.append(l);
  });
}

function fillCountSelect(sel: HTMLSelectElement, from: number, to: number, value: number) {
  sel.innerHTML = '';
  for (let n = from; n <= to; n++) sel.add(new Option(String(n), String(n)));
  sel.value = String(Math.min(Math.max(value, from), to));
}

// ---------- Cartas ----------
function placeCard(card: Card) {
  const cards = picked();
  const at = cards.indexOf(card);
  if (at !== -1 && at !== active) return; // ya está en uso en otro casillero
  setPicked(active, card);
  const next = picked().findIndex((c, i) => c === null && i > active);
  const firstEmpty = picked().indexOf(null);
  active = next !== -1 ? next : firstEmpty !== -1 ? firstEmpty : active;
  onCardsChanged();
}

function removeActive() {
  if (picked()[active] === null) return;
  setPicked(active, null);
  onCardsChanged();
}

function drawCards() {
  const cards = picked();
  slotButtons.forEach((b, i) => {
    const c = cards[i];
    b.classList.toggle('filled', c !== null);
    b.classList.toggle('active', i === active);
    b.innerHTML = c === null ? `<span class="empty-label">${i < 2 ? '?' : '＋'}</span>` : cardFace(c);
    b.setAttribute('aria-label', `${SLOT_NAMES[i]}: ${c === null ? 'vacía' : cardSpoken(c)}${i === active ? ' (seleccionada)' : ''}`);
    b.setAttribute('aria-pressed', String(i === active));
  });
  deckButtons.forEach((b, card) => {
    const at = cards.indexOf(card);
    b.disabled = at !== -1 && at !== active;
    b.classList.toggle('in-use', at !== -1);
  });
  $('stageBadge').textContent = stageLabelFor(input.board);
  $('pickTarget').innerHTML = `Elegí la carta para: <b>${SLOT_NAMES[active]}</b>${cards[active] !== null ? ' (reemplaza la actual)' : ''}`;
}

// ---------- Formulario ----------
const num = (id: string): number => {
  const v = $<HTMLInputElement>(id).value.trim();
  return v === '' ? NaN : Number(v);
};
const numOrNull = (id: string): number | null => {
  const v = $<HTMLInputElement>(id).value.trim();
  return v === '' ? null : Number(v);
};
const setVal = (id: string, v: number | null) => { $<HTMLInputElement>(id).value = v === null || Number.isNaN(v) ? '' : String(v); };
const radio = (name: string) => (document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null)?.value;
const setRadio = (name: string, v: string) => {
  const el = document.querySelector(`input[name="${name}"][value="${v}"]`) as HTMLInputElement | null;
  if (el) el.checked = true;
};

function readForm() {
  input.facing = (radio('facing') as HandInput['facing']) ?? 'check';
  input.rivals = Number($<HTMLSelectElement>('rivals').value);
  input.position = $<HTMLSelectElement>('position').value as HandInput['position'];
  input.pot = num('pot');
  input.toCall = input.facing === 'check' ? 0 : num('toCall');
  input.stack = numOrNull('stack');
  input.bigBlind = numOrNull('bigBlind');
  input.committed = numOrNull('committed') ?? 0;
  input.lastRaise = numOrNull('lastRaise');
  input.playersBehind = Number($<HTMLSelectElement>('playersBehind').value);
  input.fullBetPlayers = Number($<HTMLSelectElement>('fullBetPlayers').value);
  input.sidePots = $<HTMLInputElement>('sidePots').checked;
  input.actionReopened = !$<HTMLInputElement>('notReopened').checked;
  input.rangeId = (radio('range') as RangeId) ?? 'random';
  input.rangeNotation = $<HTMLInputElement>('rangeNotation').value;
  input.strategy = (radio('strategy') as ProfileId) ?? 'equilibrada';
  input.precision = $<HTMLSelectElement>('precision').value as HandInput['precision'];
}

function writeForm() {
  setRadio('facing', input.facing);
  $<HTMLSelectElement>('rivals').value = String(input.rivals);
  $<HTMLSelectElement>('position').value = input.position;
  setVal('pot', input.pot);
  setVal('toCall', input.toCall);
  setVal('stack', input.stack);
  setVal('bigBlind', input.bigBlind);
  setVal('committed', input.committed || null);
  setVal('lastRaise', input.lastRaise);
  $<HTMLInputElement>('sidePots').checked = input.sidePots;
  $<HTMLInputElement>('notReopened').checked = !input.actionReopened;
  setRadio('range', input.rangeId);
  setRadio('strategy', input.strategy);
  $<HTMLSelectElement>('precision').value = input.precision;
  $<HTMLInputElement>('rangeNotation').value = input.rangeId === 'custom' ? input.rangeNotation : presetById(input.rangeId)?.notation ?? '';
  syncDependentFields();
}

/** Ajusta campos que dependen de otros (visibilidad, opciones, descripciones). */
function syncDependentFields() {
  fillCountSelect($<HTMLSelectElement>('playersBehind'), 0, input.rivals, input.playersBehind);
  fillCountSelect($<HTMLSelectElement>('fullBetPlayers'), 1, input.rivals, input.fullBetPlayers);
  input.playersBehind = Number($<HTMLSelectElement>('playersBehind').value);
  input.fullBetPlayers = Number($<HTMLSelectElement>('fullBetPlayers').value);
  const toCall = $<HTMLInputElement>('toCall');
  toCall.disabled = input.facing === 'check';
  if (input.facing === 'check') toCall.value = '0';
  const short = input.facing !== 'check' && input.stack !== null && input.toCall > input.stack;
  document.querySelectorAll<HTMLElement>('[data-show]').forEach((el) => {
    const keys = el.dataset.show!.split(' ');
    el.hidden = !(keys.includes(input.facing) || (keys.includes('allin-short') && short));
  });
  if (short) ($('extraData') as HTMLDetailsElement).open = true;
  $('strategyInfo').textContent = PROFILES[input.strategy].summary;
  const rangeInfo = $('rangeInfo');
  try {
    const notation = effectiveRangeNotation(input);
    const n = rangeCombos(notation).length;
    const preset = presetById(input.rangeId);
    rangeInfo.textContent = `${preset ? preset.description + ' ' : 'Rango personalizado. '}${n} combinaciones (${((n / 1326) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} % de las manos).`;
    rangeInfo.classList.remove('error');
    $('rangeNotation').classList.remove('invalid');
  } catch (e) {
    rangeInfo.textContent = (e as Error).message;
    $('rangeNotation').classList.add('invalid');
  }
}

// ---------- Recalcular ----------
function currentKey(valid: ValidHand): string {
  return equityKey(valid.hero, valid.board, input.rivals, valid.rangeNotation, PRECISION_SAMPLES[input.precision]);
}

function rangeLabel(): string {
  return input.rangeId === 'custom' ? 'Personalizado' : presetById(input.rangeId)?.name ?? '';
}

function showErrors(issues: { field: string; message: string }[]) {
  const box = $('formErrors');
  document.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
  if (!issues.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<ul>${[...new Set(issues.map((i) => i.message))].map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
  for (const i of issues) {
    const el = document.getElementById(i.field === 'range' ? 'rangeNotation' : i.field);
    el?.classList.add('invalid');
    if (['committed', 'lastRaise', 'playersBehind', 'fullBetPlayers'].includes(i.field)) ($('extraData') as HTMLDetailsElement).open = true;
  }
}

function setResult(html: string, visible: boolean) {
  $('result').innerHTML = html;
  resultVisible = visible;
  $<HTMLButtonElement>('compare').disabled = !visible;
  if (!visible) $('compareOut').innerHTML = '';
}

function placeholder(stale = false) {
  setResult(
    stale
      ? '<p class="placeholder stale" data-testid="stale"><span aria-hidden="true">↻</span> Cambiaste cartas, rivales o rango. Tocá <b>Analizar mano</b> para recalcular la equidad.</p>'
      : '<p class="placeholder">Elegí tus cartas, completá la situación y tocá <b>Analizar mano</b>.<br>También podés cargar un escenario desde el menú «Escenarios…».</p>',
    false,
  );
}

/** Las cartas, los rivales, el rango o la precisión cambiaron: la equidad anterior deja de valer. */
function onEquityInputsChanged() {
  const wasBusy = tracker.invalidate();
  engine.cancel();
  $<HTMLButtonElement>('analyze').disabled = false;
  const hadResult = resultVisible || wasBusy || current !== null;
  current = null;
  const { issues, hand } = validateHand(input);
  if (!issues.length && hand) {
    const cached = equityCache.get(currentKey(hand));
    if (cached) {
      current = { key: currentKey(hand), equity: cached };
      showErrors([]);
      renderCurrent();
      return;
    }
  }
  if (hadResult) placeholder(true);
  else if (!resultVisible) placeholder(false);
}

/** Solo cambiaron datos de apuestas o la estrategia: se recalcula la decisión con la misma equidad. */
function onBettingChanged() {
  if (!current && !tracker.busy) return;
  const { issues } = validateHand(input);
  if (issues.length) {
    showErrors(issues);
    if (current) setResult('<p class="placeholder stale">Corregí los datos marcados para ver la decisión.</p>', false);
    return;
  }
  showErrors([]);
  if (current) renderCurrent();
}

function onCardsChanged() {
  drawCards();
  onEquityInputsChanged();
  savePrefsSoon();
}

function renderCurrent(): HandInput | null {
  if (!current) return null;
  const { issues, hand } = validateHand(input);
  if (issues.length || !hand) { showErrors(issues); return null; }
  const d = decide(input, hand, current.equity, input.strategy);
  setResult(renderDecision(d, {
    equity: current.equity,
    facts: handFacts(hand.hero, hand.board, hand.stage),
    rangeLabel: rangeLabel(),
    rangeNotation: hand.rangeNotation,
    input,
  }), true);
  if ($('compareOut').dataset.open === '1') renderComparison();
  return input;
}

function renderComparison() {
  if (!current) return;
  const { issues, hand } = validateHand(input);
  if (issues.length || !hand) return;
  const out = $('compareOut');
  out.dataset.open = '1';
  out.innerHTML = renderCompare(compareProfiles(input, hand, current.equity), input.strategy, current.equity);
}

async function analyze() {
  readForm();
  const { issues, hand } = validateHand(input);
  showErrors(issues);
  if (issues.length || !hand) {
    setResult('<p class="placeholder stale">Revisá los datos marcados antes de analizar.</p>', false);
    return;
  }
  const key = currentKey(hand);
  const cached = equityCache.get(key);
  if (cached) {
    current = { key, equity: cached };
    renderCurrent();
    addHistory(hand);
    return;
  }
  engine.cancel();
  const job = tracker.start();
  const btn = $<HTMLButtonElement>('analyze');
  btn.disabled = true;
  setResult(`<div class="progress" data-testid="progress">Simulando repartos…<div class="bar"><i id="progressBar"></i></div><small>Podés seguir editando: si cambiás cartas, rivales o rango, este cálculo se descarta.</small></div>`, false);
  try {
    const result = await engine.run(job, {
      hero: hand.hero, board: hand.board, rivals: input.rivals, rangeNotation: hand.rangeNotation,
      samples: PRECISION_SAMPLES[input.precision], seed: hashString(key),
    }, (f) => {
      if (tracker.isCurrent(job)) { const bar = document.getElementById('progressBar'); if (bar) bar.style.width = `${Math.round(f * 100)}%`; }
    });
    if (!tracker.finish(job)) return; // resultado viejo: no se muestra
    btn.disabled = false;
    equityCache.set(key, result);
    current = { key, equity: result };
    const shown = renderCurrent();
    if (shown) addHistory(hand);
  } catch (e) {
    if (!tracker.finish(job)) return;
    btn.disabled = false;
    setResult(`<p class="placeholder stale">${esc((e as Error).message)}</p>`, false);
  }
}

// ---------- Historial ----------
function addHistory(hand: ValidHand) {
  if (!current) return;
  const d = decide(input, hand, current.equity, input.strategy);
  const e = current.equity;
  const entry: HistoryEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    date: new Date().toISOString(),
    input: structuredClone(input),
    equity: e.equity, win: e.win, tie: e.tie, total: e.total, stdError: e.stdError, exact: e.exact, liveCombos: e.liveCombos,
    threshold: d.threshold,
    rangeLabel: rangeLabel(),
    stage: stageLabelFor(input.board),
    madeHand: handFacts(hand.hero, hand.board, hand.stage).madeHand,
    action: d.action,
    headline: d.headline,
  };
  history = [entry, ...history].slice(0, MAX_HISTORY);
  void api.saveHistory(history);
}

function drawHistory() {
  const list = $('historyList');
  list.innerHTML = history.length ? history.map(renderHistoryItem).join('') : '<p class="empty">Todavía no analizaste manos. Cada análisis se guarda acá.</p>';
}

function reopen(id: string) {
  const e = history.find((h) => h.id === id);
  if (!e) return;
  tracker.invalidate();
  engine.cancel();
  input = structuredClone(e.input);
  active = Math.max(0, picked().indexOf(null));
  writeForm();
  drawCards();
  const { hand } = validateHand(input);
  if (hand) {
    const snap: EquitySnapshot = { equity: e.equity, win: e.win, tie: e.tie, total: e.total, stdError: e.stdError, exact: e.exact, liveCombos: e.liveCombos };
    const key = currentKey(hand);
    equityCache.set(key, snap);
    current = { key, equity: snap };
    renderCurrent();
    renderComparison();
  }
  ($('historyDialog') as HTMLDialogElement).close();
  toast('Mano reabierta: comparala con las otras estrategias.');
}

// ---------- Preferencias ----------
let prefsTimer: number | undefined;
function savePrefsSoon() {
  window.clearTimeout(prefsTimer);
  prefsTimer = window.setTimeout(() => {
    const prefs: Preferences = { strategy: input.strategy, precision: input.precision, lastInput: input };
    void api.savePreferences(prefs);
  }, 300);
}

// ---------- Utilidades ----------
function toast(msg: string) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2800);
}

function newHand() {
  const keep = { strategy: input.strategy, precision: input.precision, rivals: input.rivals, position: input.position, stack: input.stack, bigBlind: input.bigBlind, rangeId: input.rangeId, rangeNotation: input.rangeNotation };
  input = { ...defaultInput(), ...keep };
  active = 0;
  writeForm();
  drawCards();
  showErrors([]);
  tracker.invalidate();
  engine.cancel();
  current = null;
  $<HTMLButtonElement>('analyze').disabled = false;
  placeholder(false);
  savePrefsSoon();
}

function loadScenario(id: string, autoAnalyze = true) {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) return;
  input = scenarioInput(s, input);
  active = Math.max(0, picked().indexOf(null));
  if (picked().every((c) => c !== null)) active = 6;
  writeForm();
  drawCards();
  showErrors([]);
  onEquityInputsChanged();
  savePrefsSoon();
  if (autoAnalyze) void analyze();
}

function setStrategy(id: ProfileId) {
  setRadio('strategy', id);
  readForm();
  syncDependentFields();
  onBettingChanged();
  savePrefsSoon();
}

// ---------- Teclado ----------
let rankBuffer: number | null = null;
function setBuffer(v: number | null) {
  rankBuffer = v;
  $('keyBuffer').textContent = v === null ? '' : `${RANK_CHARS[v] === 'T' ? '10' : RANK_CHARS[v]} + palo (P C D T)`;
}

function onKey(ev: KeyboardEvent) {
  const t = ev.target as HTMLElement;
  const typing = (t instanceof HTMLInputElement && !['radio', 'checkbox'].includes(t.type)) || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
  const k = ev.key.toLowerCase();
  if (document.querySelector('dialog[open]') && !(ev.key === 'F1')) return;
  if (ev.ctrlKey && ev.key === 'Enter') { ev.preventDefault(); void analyze(); return; }
  if (ev.ctrlKey && k === 'n') { ev.preventDefault(); newHand(); return; }
  if (ev.ctrlKey && k === 'h') { ev.preventDefault(); openHistory(); return; }
  if (ev.ctrlKey && k === 'k') { ev.preventDefault(); if (resultVisible) renderComparison(); return; }
  if (ev.ctrlKey && k === 'e') { ev.preventDefault(); loadScenario('ejemplo'); return; }
  if (ev.key === 'F1') { ev.preventDefault(); ($('helpDialog') as HTMLDialogElement).showModal(); return; }
  if (ev.altKey && ['1', '2', '3'].includes(ev.key)) { ev.preventDefault(); setStrategy(PROFILE_ORDER[Number(ev.key) - 1]); return; }
  if (typing || ev.ctrlKey || ev.altKey || ev.metaKey) return;

  if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
    active = (active + (ev.key === 'ArrowRight' ? 1 : 6)) % 7;
    drawCards();
    slotButtons[active].focus();
    ev.preventDefault();
    return;
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') { removeActive(); ev.preventDefault(); return; }
  if (ev.key === 'Escape') { setBuffer(null); return; }
  if (rankBuffer !== null) {
    const suit = SUITS.findIndex((s) => s.key === k);
    if (suit !== -1) {
      const card = makeCard(rankBuffer, suit);
      setBuffer(null);
      if (!deckButtons[card].disabled) placeCard(card);
      else toast('Esa carta ya está en la mesa.');
      ev.preventDefault();
      return;
    }
  }
  const rk = k === '0' ? 'T' : k.toUpperCase();
  if (rk.length === 1 && RANK_CHARS.includes(rk)) { setBuffer(RANK_CHARS.indexOf(rk)); ev.preventDefault(); }
}

function openHistory() {
  drawHistory();
  $('historyStatus').textContent = `${history.length} mano${history.length === 1 ? '' : 's'} guardada${history.length === 1 ? '' : 's'}.`;
  ($('historyDialog') as HTMLDialogElement).showModal();
}

// ---------- Eventos ----------
function wire() {
  const equityFields = ['rivals', 'precision'];
  const bettingFields = ['position', 'pot', 'toCall', 'stack', 'bigBlind', 'committed', 'lastRaise', 'playersBehind', 'fullBetPlayers', 'sidePots', 'notReopened'];
  for (const id of equityFields) $(id).addEventListener('change', () => { readForm(); syncDependentFields(); onEquityInputsChanged(); savePrefsSoon(); });
  for (const id of bettingFields) $(id).addEventListener('input', () => { readForm(); syncDependentFields(); onBettingChanged(); savePrefsSoon(); });
  document.querySelectorAll('input[name="facing"]').forEach((el) => el.addEventListener('change', () => {
    readForm();
    syncDependentFields();
    if (input.facing !== 'check' && !(input.toCall > 0)) $<HTMLInputElement>('toCall').focus();
    onBettingChanged();
    savePrefsSoon();
  }));
  document.querySelectorAll('input[name="range"]').forEach((el) => el.addEventListener('change', () => {
    readForm();
    if (input.rangeId !== 'custom') $<HTMLInputElement>('rangeNotation').value = presetById(input.rangeId)!.notation;
    else if (!input.rangeNotation.trim() || RANGE_PRESETS.some((p) => p.notation === input.rangeNotation)) $<HTMLInputElement>('rangeNotation').focus();
    readForm();
    syncDependentFields();
    onEquityInputsChanged();
    savePrefsSoon();
  }));
  $('rangeNotation').addEventListener('input', () => {
    setRadio('range', 'custom');
    readForm();
    syncDependentFields();
    onEquityInputsChanged();
    savePrefsSoon();
  });
  $('strategyGroup').addEventListener('change', () => setStrategy((radio('strategy') as ProfileId) ?? 'equilibrada'));
  $('analyze').addEventListener('click', () => void analyze());
  $('compare').addEventListener('click', () => {
    const out = $('compareOut');
    if (out.dataset.open === '1') { out.dataset.open = ''; out.innerHTML = ''; } else renderComparison();
  });
  $('removeCard').addEventListener('click', removeActive);
  $('clearBoard').addEventListener('click', () => { input.board = [null, null, null, null, null]; active = 2; onCardsChanged(); });
  $('newHand').addEventListener('click', newHand);
  $('scenario').addEventListener('change', (ev) => {
    const sel = ev.target as HTMLSelectElement;
    if (sel.value) loadScenario(sel.value);
    sel.value = '';
  });
  $('openHistory').addEventListener('click', openHistory);
  $('openHelp').addEventListener('click', () => ($('helpDialog') as HTMLDialogElement).showModal());
  document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => (b.closest('dialog') as HTMLDialogElement).close()));
  $('historyList').addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('button');
    if (!t) return;
    if (t.dataset.reopen) reopen(t.dataset.reopen);
    if (t.dataset.delete) {
      history = history.filter((h) => h.id !== t.dataset.delete);
      void api.saveHistory(history);
      drawHistory();
    }
  });
  $('exportHistory').addEventListener('click', async () => {
    try {
      const path = await api.exportHistory(history);
      $('historyStatus').textContent = path ? `Historial exportado en ${path}` : 'Exportación cancelada.';
    } catch (e) {
      $('historyStatus').textContent = `No se pudo exportar: ${(e as Error).message}`;
    }
  });
  $('importHistory').addEventListener('click', async () => {
    try {
      const res = await api.importHistory();
      if (!res) { $('historyStatus').textContent = 'Importación cancelada.'; return; }
      const before = history.length;
      history = mergeHistory(history, res.entries);
      await api.saveHistory(history);
      drawHistory();
      $('historyStatus').textContent = `Se importaron ${history.length - before} manos nuevas${res.rejected ? ` (${res.rejected} entradas inválidas descartadas)` : ''}.`;
    } catch (e) {
      $('historyStatus').textContent = `No se pudo importar: ${(e as Error).message}`;
    }
  });
  $('clearHistory').addEventListener('click', async () => {
    if (!history.length || !confirm('¿Borrar todo el historial? Exportalo antes si querés conservarlo.')) return;
    history = [];
    await api.saveHistory(history);
    drawHistory();
    $('historyStatus').textContent = 'Historial borrado.';
  });
  document.addEventListener('keydown', onKey);
}

async function init() {
  buildSlots();
  buildDeck();
  buildSelects();
  wire();
  try {
    const [prefs, hist, info] = await Promise.all([api.loadPreferences(), api.loadHistory(), api.appInfo()]);
    history = hist;
    if (prefs.lastInput) input = prefs.lastInput;
    input.strategy = prefs.strategy;
    input.precision = prefs.precision;
    $('appInfo').textContent = `Versión ${info.version} · Datos guardados en: ${info.dataPath}`;
  } catch {
    // Sin datos previos: se usan los valores por defecto.
  }
  active = Math.max(0, picked().indexOf(null));
  writeForm();
  drawCards();
  placeholder(false);
  document.body.dataset.ready = '1';
}

void init();
