import { Card, isValidCard } from './cards';
import { liveRangeCombos } from './equity';
import { parseRange, presetById } from './ranges';
import { HandInput, Stage, ValidationIssue, POSITIONS } from './types';

export function stageOf(boardCount: number): Stage | null {
  return ({ 0: 'preflop', 3: 'flop', 4: 'turn', 5: 'river' } as Record<number, Stage>)[boardCount] ?? null;
}

export const STAGE_LABEL: Record<Stage, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

/** Etapa visible mientras se cargan cartas (incluye estados intermedios). */
export function stageLabelFor(board: (Card | null)[]): string {
  const n = board.filter((c) => c !== null).length;
  const s = stageOf(n);
  if (s && board.slice(0, n).every((c) => c !== null)) return STAGE_LABEL[s];
  if (n > 0 && n < 3) return 'Flop incompleto';
  return 'Mesa incompleta';
}

export function effectiveRangeNotation(input: Pick<HandInput, 'rangeId' | 'rangeNotation'>): string {
  if (input.rangeId === 'custom') return input.rangeNotation;
  return presetById(input.rangeId)?.notation ?? 'any';
}

export interface ValidHand {
  hero: [Card, Card];
  board: Card[];
  stage: Stage;
  rangeNotation: string;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Valida los datos de la mano. Devuelve la lista de problemas (vacía si todo está bien)
 * y, si las cartas son válidas, la mano normalizada.
 */
export function validateHand(input: HandInput): { issues: ValidationIssue[]; hand: ValidHand | null } {
  const issues: ValidationIssue[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });

  const hero = input.hero;
  const board = input.board;
  if (hero.length !== 2 || hero.some((c) => c === null)) add('hero', 'Elegí tus dos cartas.');
  const all = [...hero, ...board].filter((c): c is Card => c !== null);
  if (all.some((c) => !isValidCard(c))) add('cards', 'Hay una carta inválida.');
  if (new Set(all).size !== all.length) add('cards', 'Hay cartas repetidas: cada carta puede aparecer una sola vez.');

  const flop = board.slice(0, 3).filter((c) => c !== null).length;
  const turn = board[3] ?? null;
  const river = board[4] ?? null;
  if (flop > 0 && flop < 3) add('board', 'El flop está incompleto: cargá las tres cartas del flop o ninguna.');
  if ((turn !== null || river !== null) && flop < 3) add('board', 'Para cargar el turn o el river primero completá el flop.');
  if (river !== null && turn === null) add('board', 'Para cargar el river primero cargá el turn.');

  if (!Number.isInteger(input.rivals) || input.rivals < 1 || input.rivals > 8) add('rivals', 'Los rivales en la mano deben ser entre 1 y 8.');
  if (!POSITIONS.some((p) => p.id === input.position)) add('position', 'Elegí una posición válida.');

  if (!isNum(input.pot) || input.pot <= 0) add('pot', 'El bote actual debe ser un número mayor que 0.');
  if (!isNum(input.toCall) || input.toCall < 0) add('toCall', 'Lo que falta pagar debe ser un número igual o mayor que 0.');
  if (input.facing === 'check' && isNum(input.toCall) && input.toCall > 0) {
    add('toCall', 'Si podés pasar, lo que falta pagar tiene que ser 0. Si hay una apuesta, elegí «Enfrento una apuesta».');
  }
  if (input.facing !== 'check' && isNum(input.toCall) && input.toCall <= 0) {
    add('toCall', 'Indicá cuánto te falta pagar para igualar (mayor que 0).');
  }
  if (isNum(input.pot) && isNum(input.toCall) && input.toCall > input.pot) {
    add('toCall', 'Lo que falta pagar no puede superar el bote: el bote ya incluye la apuesta que enfrentás.');
  }
  if (input.stack !== null && (!isNum(input.stack) || input.stack < 0)) add('stack', 'Tu stack debe ser un número igual o mayor que 0.');
  if (input.stack === 0 && input.facing !== 'check') add('stack', 'Con stack 0 ya estás all-in: no tenés decisión que tomar.');
  if (input.bigBlind !== null && (!isNum(input.bigBlind) || input.bigBlind <= 0)) add('bigBlind', 'La apuesta mínima debe ser mayor que 0.');
  if (!isNum(input.committed) || input.committed < 0) add('committed', 'Lo que ya pusiste en la ronda debe ser 0 o más.');
  if (input.lastRaise !== null && (!isNum(input.lastRaise) || input.lastRaise <= 0)) add('lastRaise', 'La última subida debe ser mayor que 0.');
  if (!Number.isInteger(input.playersBehind) || input.playersBehind < 0 || input.playersBehind > Math.max(0, input.rivals)) {
    add('playersBehind', 'Los jugadores que actúan después de vos deben estar entre 0 y la cantidad de rivales.');
  }
  if (!Number.isInteger(input.fullBetPlayers) || input.fullBetPlayers < 1 || input.fullBetPlayers > Math.max(1, input.rivals)) {
    add('fullBetPlayers', 'Los jugadores que pusieron la apuesta completa deben estar entre 1 y la cantidad de rivales.');
  }

  let rangeNotation = '';
  try {
    rangeNotation = effectiveRangeNotation(input);
    parseRange(rangeNotation);
  } catch (e) {
    add('range', (e as Error).message);
  }

  const boardCards = board.filter((c): c is Card => c !== null);
  const stage = stageOf(boardCards.length);
  const cardIssues = issues.some((i) => ['hero', 'cards', 'board'].includes(i.field));
  if (!cardIssues && !issues.some((i) => i.field === 'range')) {
    const live = liveRangeCombos(rangeNotation, all).length;
    if (live === 0) add('range', 'Ninguna mano del rango rival es posible con las cartas conocidas.');
    else if (live < input.rivals) add('rivals', `El rango rival solo tiene ${live} combinaciones posibles: no alcanza para ${input.rivals} rivales.`);
  }
  const hand = !cardIssues && stage ? { hero: [hero[0]!, hero[1]!] as [Card, Card], board: boardCards, stage, rangeNotation } : null;
  return { issues, hand };
}
