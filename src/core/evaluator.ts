import { Card, rankValue, suitIndex, RANK_NAMES_PLURAL, RANK_NAMES_SINGULAR } from './cards';

/**
 * Evaluador de la mejor mano de cinco cartas entre 5, 6 o 7 cartas.
 * Devuelve un puntaje entero: mayor puntaje = mejor mano; igual puntaje = empate exacto.
 * Codificación: categoría * 15^5 + cinco valores de desempate en base 15.
 */
export enum Category {
  HighCard = 0,
  Pair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export const CATEGORY_NAMES = [
  'Carta alta', 'Un par', 'Doble par', 'Trío', 'Escalera', 'Color', 'Full', 'Póker', 'Escalera de color',
];

const BASE5 = 15 ** 5;

function encode(category: number, v: number[]): number {
  let score = category;
  for (let i = 0; i < 5; i++) score = score * 15 + (v[i] || 0);
  return score;
}

/** Carta más alta de una escalera dentro de valores únicos ordenados de mayor a menor; 0 si no hay. Contempla A-2-3-4-5. */
export function straightHigh(descUnique: number[]): number {
  const vals = descUnique.includes(14) ? [...descUnique, 1] : descUnique;
  let run = 1;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] === vals[i - 1] - 1) {
      run++;
      if (run >= 5) return vals[i] + 4;
    } else run = 1;
  }
  return 0;
}

// Buffers reutilizados: el evaluador se llama cientos de miles de veces por simulación.
const counts = new Uint8Array(15);
const suitCounts = new Uint8Array(4);

export function evaluate(cards: readonly Card[]): number {
  counts.fill(0);
  suitCounts.fill(0);
  for (const c of cards) {
    counts[rankValue(c)]++;
    suitCounts[suitIndex(c)]++;
  }
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = s;

  if (flushSuit >= 0) {
    const fl: number[] = [];
    for (const c of cards) if (suitIndex(c) === flushSuit) fl.push(rankValue(c));
    fl.sort((a, b) => b - a);
    const sf = straightHigh(fl);
    if (sf) return encode(Category.StraightFlush, [sf]);
  }

  const values: number[] = [];
  let quad = 0;
  const trips: number[] = [];
  const pairs: number[] = []; // incluye rangos con 3+ (sirve para doble trío → full)
  for (let r = 14; r >= 2; r--) {
    const n = counts[r];
    if (!n) continue;
    values.push(r);
    if (n === 4) quad = quad || r;
    if (n >= 3) trips.push(r);
    if (n >= 2) pairs.push(r);
  }

  if (quad) return encode(Category.Quads, [quad, values.find((r) => r !== quad)!]);
  if (trips.length) {
    const pair = pairs.find((r) => r !== trips[0]);
    if (pair) return encode(Category.FullHouse, [trips[0], pair]);
  }
  if (flushSuit >= 0) {
    const fl: number[] = [];
    for (const c of cards) if (suitIndex(c) === flushSuit) fl.push(rankValue(c));
    fl.sort((a, b) => b - a);
    return encode(Category.Flush, fl.slice(0, 5));
  }
  const st = straightHigh(values);
  if (st) return encode(Category.Straight, [st]);
  if (trips.length) return encode(Category.Trips, [trips[0], ...values.filter((r) => r !== trips[0]).slice(0, 2)]);
  if (pairs.length >= 2) {
    return encode(Category.TwoPair, [pairs[0], pairs[1], values.find((r) => r !== pairs[0] && r !== pairs[1]) ?? 0]);
  }
  if (pairs.length) return encode(Category.Pair, [pairs[0], ...values.filter((r) => r !== pairs[0]).slice(0, 3)]);
  return encode(Category.HighCard, values.slice(0, 5));
}

export const categoryOf = (score: number): Category => Math.floor(score / BASE5) as Category;

export function tiebreakers(score: number): number[] {
  const v: number[] = [];
  let s = score;
  for (let i = 0; i < 5; i++) {
    v.unshift(s % 15);
    s = Math.floor(s / 15);
  }
  return v;
}

const plural = (v: number) => RANK_NAMES_PLURAL[v - 2];
const singular = (v: number) => RANK_NAMES_SINGULAR[v - 2];

/** Descripción en español, p. ej. "Doble par: reyes y sietes". */
export function describeScore(score: number): string {
  const cat = categoryOf(score);
  const t = tiebreakers(score);
  switch (cat) {
    case Category.StraightFlush:
      return t[0] === 14 ? 'Escalera real' : `Escalera de color al ${singular(t[0])}`;
    case Category.Quads: return `Póker de ${plural(t[0])}`;
    case Category.FullHouse: return `Full de ${plural(t[0])} y ${plural(t[1])}`;
    case Category.Flush: return `Color al ${singular(t[0])}`;
    case Category.Straight: return `Escalera al ${singular(t[0])}`;
    case Category.Trips: return `Trío de ${plural(t[0])}`;
    case Category.TwoPair: return `Doble par: ${plural(t[0])} y ${plural(t[1])}`;
    case Category.Pair: return `Par de ${plural(t[0])}`;
    default: return `Carta alta: ${singular(t[0])}`;
  }
}
