import type { ProfileId } from '../types';

/**
 * PERFILES DE ESTRATEGIA — reglas editables.
 *
 * Todos los perfiles reciben la MISMA equidad estimada; solo cambian las exigencias para actuar.
 * Las equidades se expresan entre 0 y 1.
 *
 * Exigencia para apostar/subir por valor con N rivales:
 *   parteJusta = 1 / (N + 1)
 *   exigencia  = parteJusta + K × (1 − parteJusta) + ajustePorPosición + penalizaciónMultijugador × (N − 1)
 * Con K = 0,28 y un rival, la exigencia es 0,5 + 0,28 × 0,5 = 64 %.
 */
export interface StrategyProfile {
  id: ProfileId;
  name: string;
  summary: string;
  /** K para apostar por valor cuando nadie apostó. */
  valueBetK: number;
  /** K para subir por valor frente a una apuesta. */
  raiseK: number;
  /** Puntos de equidad extra sobre el umbral cuando igualar cierra la acción y no quedan apuestas. */
  callMarginClosed: number;
  /** Puntos extra sobre el umbral cuando todavía pueden venir apuestas (la equidad es solo una referencia). */
  callMarginOpen: number;
  /** Se resta a las exigencias en posición tardía y se suma fuera de posición. 0 = ignora la posición. */
  positionAdjust: number;
  /** Puntos de equidad que se descuentan al igualar con un proyecto fuerte si pueden venir pagos futuros. */
  impliedOddsBonus: number;
  /** Exigencia extra por cada rival adicional (manos peores pagan menos en botes multijugador). */
  multiwayPenalty: number;
  /** Para apostar por valor después del flop, exige que tus cartas formen al menos un par propio. */
  requireMadeHandForValue: boolean;
  semiBluff: {
    enabled: boolean;
    /** Salidas mínimas del proyecto para considerar un semifarol. */
    minOuts: number;
    /** Equidad mínima para semifarolear (evita farolear sin chances reales). */
    minEquity: number;
    /** Máximo de rivales: con más rivales es menos probable que todos se retiren. */
    maxRivals: number;
    betFraction: number;
  };
  /** Tamaño de apuesta por valor como fracción del bote. */
  betFraction: number;
  /** Subida total = apuesta vigente × multiplicador. */
  raiseMultiplier: number;
  /** Banda (± puntos de equidad) para marcar una «Decisión ajustada». */
  closeBand: number;
  /** Equidad para igualar cuando hay botes secundarios y no se puede calcular el umbral. */
  sidePotCallEquity: number;
}

export const PROFILES: Record<ProfileId, StrategyProfile> = {
  conservadora: {
    id: 'conservadora',
    name: 'Conservadora',
    summary: 'Pasa más con manos marginales, exige más margen para igualar cuando quedan apuestas y sube solo con manos fuertes.',
    valueBetK: 0.42,
    raiseK: 0.55,
    callMarginClosed: 0.02,
    callMarginOpen: 0.08,
    positionAdjust: 0,
    impliedOddsBonus: 0,
    multiwayPenalty: 0.02,
    requireMadeHandForValue: true,
    semiBluff: { enabled: false, minOuts: 99, minEquity: 1, maxRivals: 0, betFraction: 0 },
    betFraction: 0.5,
    raiseMultiplier: 3,
    closeBand: 0.03,
    sidePotCallEquity: 0.55,
  },
  equilibrada: {
    id: 'equilibrada',
    name: 'Equilibrada',
    summary: 'Pondera el precio de igualar, la posición, la etapa, la cantidad de rivales y si manos peores pueden pagarte.',
    valueBetK: 0.28,
    raiseK: 0.42,
    callMarginClosed: 0,
    callMarginOpen: 0.03,
    positionAdjust: 0.03,
    impliedOddsBonus: 0.04,
    multiwayPenalty: 0.015,
    requireMadeHandForValue: true,
    semiBluff: { enabled: false, minOuts: 99, minEquity: 1, maxRivals: 0, betFraction: 0 },
    betFraction: 0.66,
    raiseMultiplier: 3,
    closeBand: 0.03,
    sidePotCallEquity: 0.5,
  },
  agresiva: {
    id: 'agresiva',
    name: 'Agresiva',
    summary: 'Apuesta y sube por valor con un rango más amplio y semifarolea con proyectos fuertes cuando un único rival puede retirarse.',
    valueBetK: 0.16,
    raiseK: 0.3,
    callMarginClosed: 0,
    callMarginOpen: 0.01,
    positionAdjust: 0.02,
    impliedOddsBonus: 0.06,
    multiwayPenalty: 0.01,
    requireMadeHandForValue: true,
    semiBluff: { enabled: true, minOuts: 8, minEquity: 0.3, maxRivals: 1, betFraction: 0.6 },
    betFraction: 0.75,
    raiseMultiplier: 3,
    closeBand: 0.03,
    sidePotCallEquity: 0.45,
  },
};

export const PROFILE_ORDER: ProfileId[] = ['conservadora', 'equilibrada', 'agresiva'];
