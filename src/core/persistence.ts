/**
 * Formatos persistidos (historial y preferencias) y su validación.
 * Se usa tanto en la interfaz como en el proceso principal, que valida todo lo que recibe antes de escribir en disco.
 */
import { isValidCard } from './cards';
import { defaultInput } from './scenarios';
import { ActionKind, HandInput, POSITIONS, Precision, ProfileId, RangeId } from './types';

export const HISTORY_VERSION = 1;
export const MAX_HISTORY = 500;

export interface HistoryEntry {
  id: string;
  date: string; // ISO 8601
  input: HandInput;
  equity: number;
  win: number;
  tie: number;
  total: number;
  stdError: number;
  exact: boolean;
  liveCombos: number;
  threshold: number | null;
  rangeLabel: string;
  stage: string;
  madeHand: string;
  action: ActionKind;
  headline: string;
}

export interface HistoryFile {
  app: 'mesa-de-estudio';
  version: number;
  entries: HistoryEntry[];
}

export interface Preferences {
  strategy: ProfileId;
  precision: Precision;
  lastInput: HandInput | null;
}

const PROFILE_IDS: ProfileId[] = ['conservadora', 'equilibrada', 'agresiva'];
const RANGE_IDS: RangeId[] = ['random', 'medium', 'strong', 'custom'];
const PRECISIONS: Precision[] = ['rapida', 'normal', 'precisa'];
const ACTIONS: ActionKind[] = ['PASAR', 'IGUALAR', 'RETIRARTE', 'APOSTAR', 'SUBIR'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min = -Infinity, max = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const str = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length <= max;
const cardOrNull = (v: unknown) => v === null || isValidCard(v);

/** Normaliza y valida una entrada de mano. Devuelve null si no es válida. */
export function sanitizeInput(v: unknown): HandInput | null {
  if (!isObj(v)) return null;
  const d = defaultInput();
  if (!Array.isArray(v.hero) || v.hero.length !== 2 || !v.hero.every(cardOrNull)) return null;
  if (!Array.isArray(v.board) || v.board.length !== 5 || !v.board.every(cardOrNull)) return null;
  const nullableNum = (x: unknown, fallback: number | null) => (x === null ? null : num(x, 0, 1e12) ? x : fallback);
  const out: HandInput = {
    hero: v.hero as (number | null)[],
    board: v.board as (number | null)[],
    rivals: num(v.rivals, 1, 8) && Number.isInteger(v.rivals) ? v.rivals : d.rivals,
    position: POSITIONS.some((p) => p.id === v.position) ? (v.position as HandInput['position']) : d.position,
    pot: num(v.pot, 0, 1e12) ? v.pot : d.pot,
    toCall: num(v.toCall, 0, 1e12) ? v.toCall : d.toCall,
    facing: v.facing === 'bet' || v.facing === 'allin' || v.facing === 'check' ? v.facing : d.facing,
    stack: nullableNum(v.stack, d.stack),
    bigBlind: nullableNum(v.bigBlind, d.bigBlind),
    committed: num(v.committed, 0, 1e12) ? v.committed : 0,
    lastRaise: nullableNum(v.lastRaise, null),
    playersBehind: num(v.playersBehind, 0, 8) && Number.isInteger(v.playersBehind) ? v.playersBehind : 0,
    fullBetPlayers: num(v.fullBetPlayers, 1, 8) && Number.isInteger(v.fullBetPlayers) ? v.fullBetPlayers : 1,
    sidePots: v.sidePots === true,
    actionReopened: v.actionReopened !== false,
    rangeId: RANGE_IDS.includes(v.rangeId as RangeId) ? (v.rangeId as RangeId) : 'random',
    rangeNotation: str(v.rangeNotation, 400) ? v.rangeNotation : '',
    strategy: PROFILE_IDS.includes(v.strategy as ProfileId) ? (v.strategy as ProfileId) : d.strategy,
    precision: PRECISIONS.includes(v.precision as Precision) ? (v.precision as Precision) : d.precision,
  };
  return out;
}

export function sanitizeEntry(v: unknown): HistoryEntry | null {
  if (!isObj(v)) return null;
  const input = sanitizeInput(v.input);
  if (!input) return null;
  if (!str(v.id, 80) || !str(v.date, 40) || Number.isNaN(Date.parse(v.date))) return null;
  if (!num(v.equity, 0, 1) || !num(v.win, 0, 1) || !num(v.tie, 0, 1) || !num(v.total, 0, 1e9)) return null;
  if (!ACTIONS.includes(v.action as ActionKind)) return null;
  return {
    id: v.id,
    date: v.date,
    input,
    equity: v.equity,
    win: v.win,
    tie: v.tie,
    total: v.total,
    stdError: num(v.stdError, 0, 1) ? v.stdError : 0,
    exact: v.exact === true,
    liveCombos: num(v.liveCombos, 0, 1326) ? v.liveCombos : 0,
    threshold: v.threshold === null ? null : num(v.threshold, 0, 1) ? v.threshold : null,
    rangeLabel: str(v.rangeLabel, 400) ? v.rangeLabel : '',
    stage: str(v.stage, 40) ? v.stage : '',
    madeHand: str(v.madeHand, 120) ? v.madeHand : '',
    action: v.action as ActionKind,
    headline: str(v.headline, 200) ? v.headline : '',
  };
}

/** Acepta un archivo de historial (o directamente un array de entradas). Descarta entradas inválidas. */
export function parseHistory(data: unknown): { entries: HistoryEntry[]; rejected: number } {
  const list = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.entries) ? data.entries : null;
  if (!list) throw new Error('El archivo no tiene el formato de historial de Mesa de Estudio.');
  const entries: HistoryEntry[] = [];
  let rejected = 0;
  for (const item of list.slice(0, MAX_HISTORY * 4)) {
    const e = sanitizeEntry(item);
    if (e) entries.push(e);
    else rejected++;
  }
  return { entries, rejected };
}

export function makeHistoryFile(entries: HistoryEntry[]): HistoryFile {
  return { app: 'mesa-de-estudio', version: HISTORY_VERSION, entries: entries.slice(0, MAX_HISTORY) };
}

/** Une historiales sin duplicar por id, más recientes primero. */
export function mergeHistory(a: HistoryEntry[], b: HistoryEntry[]): HistoryEntry[] {
  const map = new Map<string, HistoryEntry>();
  for (const e of [...a, ...b]) if (!map.has(e.id)) map.set(e.id, e);
  return [...map.values()].sort((x, y) => y.date.localeCompare(x.date)).slice(0, MAX_HISTORY);
}

export function sanitizePreferences(v: unknown): Preferences {
  const d: Preferences = { strategy: 'equilibrada', precision: 'normal', lastInput: null };
  if (!isObj(v)) return d;
  return {
    strategy: PROFILE_IDS.includes(v.strategy as ProfileId) ? (v.strategy as ProfileId) : d.strategy,
    precision: PRECISIONS.includes(v.precision as Precision) ? (v.precision as Precision) : d.precision,
    lastInput: v.lastInput ? sanitizeInput(v.lastInput) : null,
  };
}
