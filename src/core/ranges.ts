import { Card, RANK_CHARS, makeCard } from './cards';

/**
 * RANGOS RIVALES — supuestos editables.
 *
 * Un rango es la lista de manos iniciales con las que suponemos que un rival sigue en la mano.
 * Se escriben con notación estándar separada por comas:
 *   "88+"  → pares de 88 a AA          "77"   → solo par de sietes
 *   "AJs+" → AJ, AQ, AK del mismo palo  "ATo+" → AT, AJ, AQ, AK de distinto palo
 *   "KQs"  → solo KQ del mismo palo     "T9"   → T9 de cualquier combinación
 *   "22-66" → pares de 22 a 66
 * Para cambiar un rango predefinido, editá la notación de abajo; la app también permite
 * escribir un rango personalizado desde la interfaz.
 */
export interface RangePreset {
  id: 'random' | 'medium' | 'strong';
  name: string;
  notation: string;
  description: string;
}

export const RANGE_PRESETS: RangePreset[] = [
  {
    id: 'random',
    name: 'Aleatorio',
    notation: 'any',
    description: 'Cualquier combinación de dos cartas (1326 combinaciones antes de quitar las cartas conocidas).',
  },
  {
    id: 'medium',
    name: 'Intermedio',
    notation: '22+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, ATo+, KTo+, QTo+, JTo',
    description: 'Manos razonables para seguir jugando: todos los pares, ases del mismo palo, figuras conectadas y ases altos (≈ 22 % de las manos).',
  },
  {
    id: 'strong',
    name: 'Fuerte',
    notation: '88+, AJs+, KQs, AQo+',
    description: 'Solo manos premium: pares de 88 en adelante, AJs+, KQs y AQo+ (≈ 6 % de las manos). Es la «selección fuerte» del prototipo original.',
  },
];

export type Combo = [Card, Card];

let allCombosCache: Combo[] | null = null;
export function allCombos(): Combo[] {
  if (!allCombosCache) {
    allCombosCache = [];
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) allCombosCache.push([a, b]);
  }
  return allCombosCache;
}

/** Tipo de mano inicial: par, suited o offsuit, con rangos 0..12 (hi >= lo). */
interface HandClass { hi: number; lo: number; kind: 'pair' | 's' | 'o' | 'any' }

function classCombos(c: HandClass): Combo[] {
  const out: Combo[] = [];
  for (let s1 = 0; s1 < 4; s1++) {
    for (let s2 = 0; s2 < 4; s2++) {
      if (c.kind === 'pair') {
        if (s2 > s1) out.push([makeCard(c.hi, s1), makeCard(c.lo, s2)]);
        continue;
      }
      if (c.kind === 's' && s1 !== s2) continue;
      if (c.kind === 'o' && s1 === s2) continue;
      out.push([makeCard(c.hi, s1), makeCard(c.lo, s2)]);
    }
  }
  return out;
}

const rankOf = (ch: string): number => {
  const i = RANK_CHARS.indexOf(ch.toUpperCase());
  if (i < 0) throw new Error(`Rango de carta inválido: «${ch}»`);
  return i;
};

/** Convierte una notación de rango en clases de manos. Lanza un Error en español si hay un término inválido. */
export function parseRange(notation: string): HandClass[] {
  const text = notation.trim();
  if (!text) throw new Error('El rango está vacío.');
  if (/^(any|aleatorio|todas)$/i.test(text)) {
    const out: HandClass[] = [];
    for (let hi = 0; hi < 13; hi++) for (let lo = 0; lo <= hi; lo++) out.push({ hi, lo, kind: hi === lo ? 'pair' : 'any' });
    return out;
  }
  const classes: HandClass[] = [];
  for (const raw of text.split(/[,;\s]+/).filter(Boolean)) {
    const term = raw.replace(/10/g, 'T').toUpperCase();
    let m: RegExpExecArray | null;
    if ((m = /^([2-9TJQKA])\1(\+)?$/.exec(term))) {
      const r = rankOf(m[1]);
      for (let x = r; x <= (m[2] ? 12 : r); x++) classes.push({ hi: x, lo: x, kind: 'pair' });
    } else if ((m = /^([2-9TJQKA])\1-([2-9TJQKA])\2$/.exec(term))) {
      const a = rankOf(m[1]), b = rankOf(m[2]);
      for (let x = Math.min(a, b); x <= Math.max(a, b); x++) classes.push({ hi: x, lo: x, kind: 'pair' });
    } else if ((m = /^([2-9TJQKA])([2-9TJQKA])([SO])?(\+)?$/.exec(term))) {
      let hi = rankOf(m[1]), lo = rankOf(m[2]);
      if (hi === lo) throw new Error(`Término inválido: «${raw}»`);
      if (lo > hi) [hi, lo] = [lo, hi];
      const kind = m[3] === 'S' ? 's' : m[3] === 'O' ? 'o' : 'any';
      for (let x = lo; x <= (m[4] ? hi - 1 : lo); x++) classes.push({ hi, lo: x, kind });
    } else {
      throw new Error(`No entiendo el término «${raw}». Ejemplos válidos: 88+, AJs+, KQo, T9s.`);
    }
  }
  return classes;
}

/** Combinaciones únicas del rango (sin quitar cartas muertas). */
export function rangeCombos(notation: string): Combo[] {
  const seen = new Set<number>();
  const out: Combo[] = [];
  for (const cls of parseRange(notation)) {
    const combos = cls.kind === 'any'
      ? [...classCombos({ ...cls, kind: 's' }), ...classCombos({ ...cls, kind: 'o' })]
      : classCombos(cls);
    for (const [a, b] of combos) {
      const key = Math.min(a, b) * 52 + Math.max(a, b);
      if (!seen.has(key)) {
        seen.add(key);
        out.push([a, b]);
      }
    }
  }
  return out;
}

export function presetById(id: string): RangePreset | undefined {
  return RANGE_PRESETS.find((p) => p.id === id);
}

/** Porcentaje del total de 1326 manos que representa un rango. */
export function rangePercent(notation: string): number {
  return rangeCombos(notation).length / 1326;
}
