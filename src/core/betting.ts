import { HandInput, Stage } from './types';

/**
 * Precio de igualar y legalidad de acciones (No-Limit).
 */
export interface PotOdds {
  /** Fichas que efectivamente ponés al igualar (puede ser menos si quedás all-in). */
  callAmount: number;
  /** true si igualar te deja all-in por menos de lo que falta pagar. */
  allInForLess: boolean;
  /** Fichas rivales que no podés disputar (se devuelven o van a un bote secundario sin vos). */
  excluded: number;
  /** Bote que podés disputar antes de pagar. */
  contestablePot: number;
  /** Umbral para igualar = costo ÷ (bote disputable + costo). null si no se puede calcular. */
  threshold: number | null;
  unavailableReason?: string;
}

export function potOdds(input: HandInput): PotOdds {
  if (input.facing === 'check' || input.toCall <= 0) {
    return { callAmount: 0, allInForLess: false, excluded: 0, contestablePot: input.pot, threshold: 0 };
  }
  const allInForLess = input.stack !== null && input.stack < input.toCall;
  const callAmount = allInForLess ? input.stack! : input.toCall;
  // Cada jugador que puso la apuesta completa aportó (toCall - stack) fichas que no podés igualar.
  const excluded = allInForLess ? (input.toCall - input.stack!) * Math.max(1, input.fullBetPlayers) : 0;
  const contestablePot = Math.max(0, input.pot - excluded);
  if (input.sidePots) {
    return {
      callAmount, allInForLess, excluded, contestablePot, threshold: null,
      unavailableReason:
        'Hay botes secundarios con distintos rivales elegibles: el porcentaje mínimo depende de tu equidad en cada bote y no se puede calcular con un solo número.',
    };
  }
  return { callAmount, allInForLess, excluded, contestablePot, threshold: callAmount / (contestablePot + callAmount) };
}

export type Legality = 'legal' | 'illegal' | 'unknown';

export interface LegalActions {
  canCheck: boolean;
  canFold: boolean;
  canCall: boolean;
  /** Apostar (sin apuesta previa) o subir (con apuesta previa). */
  aggressive: { kind: 'bet' | 'raise'; status: Legality; reason?: string; minTotal?: number; maxTotal?: number; currentBet: number };
  /** Notas sobre supuestos tomados (p. ej. última subida estimada). */
  notes: string[];
}

/** Apuesta total vigente en la ronda (lo que hay que llegar a tener puesto). */
export const currentBetOf = (input: HandInput): number => input.committed + (input.facing === 'check' ? 0 : input.toCall);

export function legalActions(input: HandInput, stage: Stage): LegalActions {
  const notes: string[] = [];
  const canCheck = input.facing === 'check';
  const currentBet = currentBetOf(input);
  // Preflop, aunque puedas pasar (opción de la ciega grande), ya hay una apuesta: la acción agresiva es subir.
  const kind: 'bet' | 'raise' = currentBet > 0 ? 'raise' : 'bet';
  const base = { kind, currentBet } as const;

  const opponentsCanRespond = !(input.facing === 'allin' && input.rivals === 1);
  let aggressive: LegalActions['aggressive'];

  if (!opponentsCanRespond) {
    aggressive = { ...base, status: 'illegal', reason: 'El único rival ya está all-in: nadie podría responder a una subida.' };
  } else if (!canCheck && !input.actionReopened) {
    aggressive = { ...base, status: 'illegal', reason: 'El all-in incompleto no te reabre la acción: solo podés igualar o retirarte.' };
  } else if (input.stack === null) {
    aggressive = { ...base, status: 'unknown', reason: `Cargá tu stack para evaluar ${kind === 'bet' ? 'una apuesta' : 'una subida'}.` };
  } else if (input.stack <= (canCheck ? 0 : input.toCall)) {
    aggressive = { ...base, status: 'illegal', reason: 'No tenés fichas suficientes para superar lo que hay que igualar.' };
  } else {
    const maxTotal = input.committed + input.stack;
    let minTotal: number | null = null;
    if (kind === 'bet') {
      if (input.bigBlind === null) {
        aggressive = { ...base, status: 'unknown', reason: 'Cargá la apuesta mínima (ciega grande) para validar el tamaño de la apuesta.' };
      } else minTotal = input.bigBlind;
    } else {
      let increment = input.lastRaise;
      if (increment === null) {
        if (stage === 'preflop' && input.bigBlind !== null) increment = Math.max(input.bigBlind, currentBet - input.bigBlind);
        else increment = Math.max(currentBet, input.bigBlind ?? 0);
        if (increment > 0 && !canCheck) notes.push(`Supuse que la última subida fue de ${fmt(increment)} fichas; si fue otra, cargala en «Datos extra».`);
      }
      if (input.bigBlind !== null) increment = Math.max(increment, input.bigBlind);
      if (increment <= 0) {
        aggressive = { ...base, status: 'unknown', reason: 'Cargá la apuesta mínima (ciega grande) para calcular la subida mínima.' };
      } else minTotal = currentBet + increment;
    }
    if (minTotal !== null) {
      // Si no llegás al mínimo, igual podés ir all-in (subida incompleta).
      aggressive = { ...base, status: 'legal', minTotal: Math.min(minTotal, maxTotal), maxTotal };
    }
  }
  return { canCheck, canFold: !canCheck, canCall: !canCheck, aggressive: aggressive!, notes };
}

export const fmt = (n: number): string => Math.round(n).toLocaleString('es-AR');

/** Redondea un tamaño a un número "jugable": enteros, y múltiplos de 5 o 10 en montos grandes. */
export function niceAmount(n: number): number {
  if (n >= 1000) return Math.round(n / 10) * 10;
  if (n >= 100) return Math.round(n / 5) * 5;
  return Math.round(n);
}

/**
 * Ajusta un total deseado a los límites legales. Si queda cerca del stack completo, propone all-in.
 */
export function clampTotal(desired: number, minTotal: number, maxTotal: number): { total: number; allIn: boolean } {
  let total = Math.max(minTotal, Math.min(maxTotal, niceAmount(desired)));
  if (total >= maxTotal * 0.85) total = maxTotal;
  return { total, allIn: total === maxTotal };
}
