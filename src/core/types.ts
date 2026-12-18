import type { Card } from './cards';

export type Stage = 'preflop' | 'flop' | 'turn' | 'river';
/** Situación frente a la acción: puedo pasar gratis, enfrento una apuesta, o enfrento un all-in. */
export type Facing = 'check' | 'bet' | 'allin';
export type Position = 'UTG' | 'MP' | 'CO' | 'BTN' | 'SB' | 'BB';
export type RangeId = 'random' | 'medium' | 'strong' | 'custom';
export type ProfileId = 'conservadora' | 'equilibrada' | 'agresiva';
export type Precision = 'rapida' | 'normal' | 'precisa';
export type ActionKind = 'PASAR' | 'IGUALAR' | 'RETIRARTE' | 'APOSTAR' | 'SUBIR';

export const POSITIONS: { id: Position; label: string; group: 'temprana' | 'media' | 'tardia' | 'ciegas' }[] = [
  { id: 'UTG', label: 'UTG · primera en hablar', group: 'temprana' },
  { id: 'MP', label: 'MP · media', group: 'media' },
  { id: 'CO', label: 'CO · cutoff', group: 'tardia' },
  { id: 'BTN', label: 'BTN · botón', group: 'tardia' },
  { id: 'SB', label: 'SB · ciega chica', group: 'ciegas' },
  { id: 'BB', label: 'BB · ciega grande', group: 'ciegas' },
];

export const PRECISION_SAMPLES: Record<Precision, number> = { rapida: 6000, normal: 20000, precisa: 60000 };

/** Datos que el usuario carga. Los importes son fichas. `null` = dato desconocido. */
export interface HandInput {
  hero: (Card | null)[]; // 2 lugares
  board: (Card | null)[]; // 5 lugares: flop (0-2), turn (3), river (4)
  rivals: number;
  position: Position;
  /** Bote actual, incluidas las apuestas de esta ronda. */
  pot: number;
  /** Lo que te falta poner para igualar. */
  toCall: number;
  facing: Facing;
  /** Fichas que te quedan antes de actuar (stack). */
  stack: number | null;
  /** Apuesta mínima del formato (normalmente la ciega grande). */
  bigBlind: number | null;
  /** Fichas que ya pusiste en esta ronda (p. ej. tu ciega). */
  committed: number;
  /** Incremento de la última apuesta o subida en esta ronda. Si es null se estima. */
  lastRaise: number | null;
  /** Jugadores que todavía pueden actuar después de vos en esta ronda. 0 = igualar cierra la acción. */
  playersBehind: number;
  /** Jugadores (rivales) que ya pusieron la apuesta completa; importa si igualás all-in por menos. */
  fullBetPlayers: number;
  /** Hay botes secundarios con distintos rivales elegibles (un rival all-in por menos y otros con más fichas). */
  sidePots: boolean;
  /** false si un all-in incompleto no te reabre la acción (ya actuaste y no hubo subida completa). */
  actionReopened: boolean;
  rangeId: RangeId;
  rangeNotation: string;
  strategy: ProfileId;
  precision: Precision;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface EquitySnapshot {
  equity: number;
  win: number;
  tie: number;
  total: number;
  stdError: number;
  exact: boolean;
  liveCombos: number;
}
