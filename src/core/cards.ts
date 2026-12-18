/**
 * Representación de cartas.
 * Cada carta es un entero 0..51: rango = card % 13 (0 = 2 … 12 = A), palo = floor(card / 13).
 * Se conserva la codificación del prototipo original (Poker_Holdem.html).
 */
export type Card = number;

export const RANK_CHARS = '23456789TJQKA';
export const SUITS = [
  { id: 's', symbol: '♠', name: 'picas', key: 'p', red: false },
  { id: 'h', symbol: '♥', name: 'corazones', key: 'c', red: true },
  { id: 'd', symbol: '♦', name: 'diamantes', key: 'd', red: true },
  { id: 'c', symbol: '♣', name: 'tréboles', key: 't', red: false },
] as const;

export const RANK_NAMES_SINGULAR = ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'jota', 'reina', 'rey', 'as'];
export const RANK_NAMES_PLURAL = ['doses', 'treses', 'cuatros', 'cincos', 'seises', 'sietes', 'ochos', 'nueves', 'dieces', 'jotas', 'reinas', 'reyes', 'ases'];

export const FULL_DECK: readonly Card[] = Array.from({ length: 52 }, (_, i) => i);

/** Rango numérico 2..14 (as = 14). */
export const rankValue = (card: Card): number => (card % 13) + 2;
/** Índice de rango 0..12. */
export const rankIndex = (card: Card): number => card % 13;
export const suitIndex = (card: Card): number => Math.floor(card / 13);
export const makeCard = (rank: number, suit: number): Card => suit * 13 + rank;

export const isValidCard = (c: unknown): c is Card => Number.isInteger(c) && (c as number) >= 0 && (c as number) < 52;

/** Texto visible, p. ej. "A♠". "T" se muestra como "10" para mayor legibilidad. */
export function cardLabel(card: Card): string {
  const r = RANK_CHARS[rankIndex(card)];
  return (r === 'T' ? '10' : r) + SUITS[suitIndex(card)].symbol;
}

/** Nombre accesible, p. ej. "as de picas". */
export function cardSpoken(card: Card): string {
  return `${RANK_NAMES_SINGULAR[rankIndex(card)]} de ${SUITS[suitIndex(card)].name}`;
}

/** Código compacto "As", "Th", "2c" (formato estándar en inglés, usado en pruebas y rangos). */
export function cardCode(card: Card): string {
  return RANK_CHARS[rankIndex(card)] + SUITS[suitIndex(card)].id;
}

export function parseCard(code: string): Card {
  const m = /^([2-9TJQKA]|10)([shdc])$/i.exec(code.trim());
  if (!m) throw new Error(`Carta inválida: ${code}`);
  const r = m[1].toUpperCase() === '10' ? 'T' : m[1].toUpperCase();
  const rank = RANK_CHARS.indexOf(r);
  const suit = SUITS.findIndex((s) => s.id === m[2].toLowerCase());
  return makeCard(rank, suit);
}

export function parseCards(text: string): Card[] {
  return text.trim() ? text.trim().split(/\s+/).map(parseCard) : [];
}

export const isRedCard = (card: Card): boolean => SUITS[suitIndex(card)].red;
