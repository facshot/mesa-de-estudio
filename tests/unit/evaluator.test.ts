import { describe, expect, it } from 'vitest';
import { parseCards } from '../../src/core/cards';
import { Category, categoryOf, describeScore, evaluate } from '../../src/core/evaluator';

const ev = (s: string) => evaluate(parseCards(s));

describe('evaluador de manos', () => {
  it('reconoce cada categoría', () => {
    expect(categoryOf(ev('As Kd 9c 7h 3s 2d 4c'))).toBe(Category.HighCard);
    expect(categoryOf(ev('As Ad 9c 7h 3s'))).toBe(Category.Pair);
    expect(categoryOf(ev('As Ad 9c 9h 3s'))).toBe(Category.TwoPair);
    expect(categoryOf(ev('As Ad Ac 9h 3s'))).toBe(Category.Trips);
    expect(categoryOf(ev('9s Td Jc Qh Ks'))).toBe(Category.Straight);
    expect(categoryOf(ev('2s 7s 9s Js Ks'))).toBe(Category.Flush);
    expect(categoryOf(ev('As Ad Ac 9h 9s'))).toBe(Category.FullHouse);
    expect(categoryOf(ev('As Ad Ac Ah 9s'))).toBe(Category.Quads);
    expect(categoryOf(ev('5h 6h 7h 8h 9h'))).toBe(Category.StraightFlush);
  });

  it('escalera al cinco (A-2-3-4-5) pierde con escalera al seis', () => {
    const wheel = ev('Ac 2d 3h 4s 5c Kd Kh');
    expect(categoryOf(wheel)).toBe(Category.Straight);
    expect(describeScore(wheel)).toBe('Escalera al cinco');
    expect(ev('2d 3h 4s 5c 6d Kh Kc')).toBeGreaterThan(wheel);
  });

  it('escalera de color al cinco', () => {
    expect(describeScore(ev('Ah 2h 3h 4h 5h 9c Td'))).toBe('Escalera de color al cinco');
  });

  it('doble trío forma full con el trío más alto', () => {
    const s = ev('Ks Kd Kc 7h 7s 7d 2c');
    expect(categoryOf(s)).toBe(Category.FullHouse);
    expect(describeScore(s)).toBe('Full de reyes y sietes');
    expect(s).toBeGreaterThan(ev('Qs Qd Qc As Ad 3c 2c'));
  });

  it('desempata por kickers', () => {
    expect(ev('As Ad Kc 7h 3s 2d 4c')).toBeGreaterThan(ev('Ah Ac Qc 7d 3h 2s 4d'));
    // Quinto kicker
    expect(ev('As Ad Kc Qh 9s')).toBeGreaterThan(ev('Ah Ac Kd Qs 8d'));
    // Doble par: decide el kicker
    expect(ev('Ks Kd 7c 7h Ad')).toBeGreaterThan(ev('Kh Kc 7d 7s Qc'));
    // Póker: decide el kicker
    expect(ev('9s 9d 9c 9h As 2d 3c')).toBeGreaterThan(ev('9s 9d 9c 9h Ks Qd Jc'));
    // Color: compara las cinco cartas
    expect(ev('As Ks 9s 7s 3s')).toBeGreaterThan(ev('Ah Kh 9h 7h 2h'));
  });

  it('con tres pares usa el tercero como kicker si es más alto que la carta suelta', () => {
    expect(ev('Ks Kd 9c 9h 5s 5d 2c')).toBe(ev('Kh Kc 9d 9s 5c 3h 2d'));
  });

  it('el color de seis o siete cartas usa las cinco más altas', () => {
    expect(ev('As 2s 5s 8s Ts Qs 3d')).toBe(ev('Ah 5h 8h Th Qh 9c 9d'));
  });

  it('empate cuando la mesa juega para ambos', () => {
    const board = 'As Ks Qs Js Ts';
    expect(ev(`2c 3d ${board}`)).toBe(ev(`4h 5h ${board}`));
  });

  it('el color le gana a la escalera y el full al color', () => {
    expect(ev('2s 7s 9s Js Ks')).toBeGreaterThan(ev('9s Td Jc Qh Ah'));
    expect(ev('2s 2d 2c 3s 3d')).toBeGreaterThan(ev('As Ks Qs Js 9s'));
  });
});
