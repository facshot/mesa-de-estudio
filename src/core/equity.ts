import { Card } from './cards';
import { evaluate } from './evaluator';
import { Combo, rangeCombos } from './ranges';
import { mulberry32 } from './rng';

export interface EquityRequest {
  hero: Card[];
  board: Card[];
  rivals: number;
  /** Notación del rango rival (todos los rivales usan el mismo supuesto). */
  rangeNotation: string;
  samples: number;
  seed: number;
}

export interface EquityResult {
  /** Parte esperada del bote: victorias + parte proporcional de los empates. */
  equity: number;
  win: number;
  tie: number;
  /** Repartos válidos simulados. */
  total: number;
  /** Error estándar de la estimación de equidad. */
  stdError: number;
  /** Combinaciones del rango compatibles con las cartas conocidas. */
  liveCombos: number;
  /** true si el conteo fue exacto (no Monte Carlo). */
  exact: boolean;
}

export class EquityError extends Error {}

/** Combinaciones del rango que no chocan con las cartas conocidas. */
export function liveRangeCombos(notation: string, dead: readonly Card[]): Combo[] {
  const deadSet = new Set(dead);
  return rangeCombos(notation).filter(([a, b]) => !deadSet.has(a) && !deadSet.has(b));
}

function share(heroScore: number, scores: number[]): number {
  let split = 1;
  for (const s of scores) {
    if (s > heroScore) return 0;
    if (s === heroScore) split++;
  }
  return 1 / split;
}

/**
 * Equidad exacta cuando la mesa está completa y hay un solo rival: se recorren todas las manos compatibles.
 */
function exactRiverHeadsUp(hero: Card[], board: Card[], combos: Combo[]): EquityResult {
  const heroScore = evaluate([...hero, ...board]);
  let wins = 0, ties = 0, sum = 0, sumSq = 0;
  for (const [a, b] of combos) {
    const s = evaluate([a, b, ...board]);
    const sh = s < heroScore ? 1 : s === heroScore ? 0.5 : 0;
    if (sh === 1) wins++;
    else if (sh === 0.5) ties++;
    sum += sh;
    sumSq += sh * sh;
  }
  const n = combos.length;
  const eq = sum / n;
  return { equity: eq, win: wins / n, tie: ties / n, total: n, stdError: 0, liveCombos: n, exact: true };
}

/**
 * Simulación Monte Carlo de la equidad.
 * En cada reparto: se eligen manos rivales del rango sin repetir cartas (rechazando repartos en conflicto,
 * lo que da un muestreo uniforme sobre las combinaciones compatibles), y luego se completa la mesa
 * con las cartas restantes. Los empates reparten el bote en partes iguales.
 */
export function simulateEquity(req: EquityRequest, onProgress?: (done: number, partial: number) => void): EquityResult {
  const { hero, board, rivals } = req;
  if (hero.length !== 2) throw new EquityError('Faltan tus dos cartas.');
  if (![0, 3, 4, 5].includes(board.length)) throw new EquityError('La mesa debe tener 0, 3, 4 o 5 cartas.');
  if (new Set([...hero, ...board]).size !== hero.length + board.length) throw new EquityError('Hay cartas repetidas.');
  if (!Number.isInteger(rivals) || rivals < 1 || rivals > 8) throw new EquityError('La cantidad de rivales debe estar entre 1 y 8.');

  const known = [...hero, ...board];
  const combos = liveRangeCombos(req.rangeNotation, known);
  if (combos.length === 0) throw new EquityError('El rango rival no tiene combinaciones compatibles con las cartas conocidas.');

  if (board.length === 5 && rivals === 1) return exactRiverHeadsUp(hero, board, combos);

  const rnd = mulberry32(req.seed);
  const knownSet = new Set(known);
  const stub = Array.from({ length: 52 }, (_, i) => i).filter((c) => !knownSet.has(c));
  const used = new Uint8Array(52);
  const missing = 5 - board.length;
  const table: Card[] = [...board, 0, 0, 0, 0, 0].slice(0, 5);
  const seven: Card[] = [0, 0, 0, 0, 0, 0, 0];
  const rivalHands: Card[] = new Array(rivals * 2).fill(0);
  const rivalScores: number[] = new Array(rivals).fill(0);
  const pile = stub.slice();

  let wins = 0, ties = 0, sum = 0, sumSq = 0, total = 0, attempts = 0;
  const maxAttempts = req.samples * 200;
  const progressEvery = Math.max(500, Math.floor(req.samples / 20));

  while (total < req.samples && attempts < maxAttempts) {
    attempts++;
    // 1) Manos rivales del rango, sin cartas repetidas entre rivales.
    let ok = true;
    const touched: Card[] = [];
    for (let r = 0; r < rivals; r++) {
      const [a, b] = combos[Math.floor(rnd() * combos.length)];
      if (used[a] || used[b]) { ok = false; break; }
      used[a] = 1; used[b] = 1; touched.push(a, b);
      rivalHands[r * 2] = a; rivalHands[r * 2 + 1] = b;
    }
    if (!ok) { for (const c of touched) used[c] = 0; continue; }

    // 2) Completar la mesa con cartas que nadie tiene (Fisher-Yates parcial sobre el mazo restante).
    let n = 0;
    for (const c of stub) if (!used[c]) pile[n++] = c;
    for (let i = 0; i < missing; i++) {
      const j = i + Math.floor(rnd() * (n - i));
      const t = pile[i]; pile[i] = pile[j]; pile[j] = t;
      table[board.length + i] = pile[i];
    }
    for (const c of touched) used[c] = 0;

    // 3) Showdown.
    for (let i = 0; i < 5; i++) seven[i + 2] = table[i];
    seven[0] = hero[0]; seven[1] = hero[1];
    const heroScore = evaluate(seven);
    for (let r = 0; r < rivals; r++) {
      seven[0] = rivalHands[r * 2]; seven[1] = rivalHands[r * 2 + 1];
      rivalScores[r] = evaluate(seven);
    }
    const sh = share(heroScore, rivalScores);
    if (sh === 1) wins++;
    else if (sh > 0) ties++;
    sum += sh;
    sumSq += sh * sh;
    total++;
    if (onProgress && total % progressEvery === 0) onProgress(total, sum / total);
  }

  if (total < Math.min(200, req.samples)) {
    throw new EquityError(
      'Hay muy pocas combinaciones posibles para repartir manos a tantos rivales con este rango. Probá con menos rivales o con un rango más amplio.',
    );
  }
  const mean = sum / total;
  const variance = Math.max(0, sumSq / total - mean * mean);
  return {
    equity: mean,
    win: wins / total,
    tie: ties / total,
    total,
    stdError: Math.sqrt(variance / total),
    liveCombos: combos.length,
    exact: false,
  };
}
