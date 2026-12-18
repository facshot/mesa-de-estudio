import { Card, rankValue, suitIndex, SUITS } from './cards';
import { Category, categoryOf, evaluate, straightHigh } from './evaluator';

export interface DrawInfo {
  /** Proyectos detectados, en texto. */
  labels: string[];
  /** Salidas aproximadas (sin contar solapamientos dobles). */
  outs: number;
  /** Proyecto fuerte: color, escalera abierta o combinado (≈ 8+ salidas). */
  strong: boolean;
  flushDraw: boolean;
  straightDraw: 'none' | 'gutshot' | 'open';
}

const NONE: DrawInfo = { labels: [], outs: 0, strong: false, flushDraw: false, straightDraw: 'none' };

function uniqueDesc(cards: readonly Card[]): number[] {
  return [...new Set(cards.map(rankValue))].sort((a, b) => b - a);
}

/** Valores de carta (2..14) que completarían una escalera. */
function straightCompleters(cards: readonly Card[]): number[] {
  const base = uniqueDesc(cards);
  const out: number[] = [];
  for (let v = 2; v <= 14; v++) {
    if (base.includes(v)) continue;
    const vals = [...base, v].sort((a, b) => b - a);
    if (straightHigh(vals)) out.push(v);
  }
  return out;
}

/**
 * Detecta proyectos de color y escalera que usan al menos una carta propia.
 * Solo tiene sentido en flop y turn (en river ya no quedan cartas por venir).
 */
export function detectDraws(hero: readonly Card[], board: readonly Card[]): DrawInfo {
  if (board.length < 3 || board.length > 4) return NONE;
  const all = [...hero, ...board];
  const cat = categoryOf(evaluate(all));
  const labels: string[] = [];
  let outs = 0;
  let flushDraw = false;
  let straightDraw: DrawInfo['straightDraw'] = 'none';

  if (cat < Category.Flush) {
    for (let s = 0; s < 4; s++) {
      const total = all.filter((c) => suitIndex(c) === s).length;
      const mine = hero.filter((c) => suitIndex(c) === s).length;
      if (total === 4 && mine >= 1) {
        flushDraw = true;
        const nut = hero.some((c) => suitIndex(c) === s && rankValue(c) === 14);
        labels.push(`Proyecto de color a ${SUITS[s].name}${nut ? ' (al as)' : ''}`);
        outs += 9;
      } else if (total === 3 && mine >= 1 && board.length === 3 && mine === 2) {
        labels.push(`Color por la puerta de atrás (${SUITS[s].name})`);
      }
    }
  }

  if (cat < Category.Straight) {
    const mineCompleters = straightCompleters(all);
    const boardCompleters = new Set(straightCompleters(board));
    const useful = mineCompleters.filter((v) => !boardCompleters.has(v));
    if (useful.length >= 2) {
      straightDraw = 'open';
      labels.push('Proyecto de escalera abierta (dos puntas)');
      outs += flushDraw ? 6 : 8;
    } else if (useful.length === 1) {
      straightDraw = 'gutshot';
      labels.push('Proyecto de escalera interna');
      outs += flushDraw ? 3 : 4;
    }
  }

  if (flushDraw && straightDraw !== 'none') labels.push('Proyecto combinado');
  return { labels, outs, strong: outs >= 8, flushDraw, straightDraw };
}
