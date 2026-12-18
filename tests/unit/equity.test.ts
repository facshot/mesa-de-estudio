import { describe, expect, it } from 'vitest';
import { parseCards } from '../../src/core/cards';
import { simulateEquity, EquityError, liveRangeCombos } from '../../src/core/equity';
import { RANGE_PRESETS, rangeCombos, parseRange } from '../../src/core/ranges';

const req = (hero: string, board: string, rivals: number, range = 'any', samples = 20000, seed = 7) => ({
  hero: parseCards(hero), board: parseCards(board), rivals, rangeNotation: range, samples, seed,
});

describe('rangos', () => {
  it('cuenta las combinaciones de cada rango', () => {
    expect(rangeCombos('any')).toHaveLength(1326);
    expect(rangeCombos('88+, AJs+, KQs, AQo+')).toHaveLength(7 * 6 + 4 * 4 + 2 * 12);
    expect(rangeCombos('AKs')).toHaveLength(4);
    expect(rangeCombos('AKo')).toHaveLength(12);
    expect(rangeCombos('AK')).toHaveLength(16);
    expect(rangeCombos('22-44')).toHaveLength(18);
    for (const p of RANGE_PRESETS) expect(rangeCombos(p.notation).length).toBeGreaterThan(0);
  });
  it('rechaza notación inválida con un mensaje claro', () => {
    expect(() => parseRange('AXs')).toThrow(/No entiendo/);
    expect(() => parseRange('')).toThrow(/vacío/);
  });
  it('quita combinaciones que usan cartas conocidas', () => {
    expect(liveRangeCombos('AA', parseCards('As'))).toHaveLength(3);
  });
});

describe('equidad', () => {
  it('reparte el bote cuando toda la mesa juega la misma mano', () => {
    for (const rivals of [1, 2, 4]) {
      const r = simulateEquity(req('2c 3d', 'As Ks Qs Js Ts', rivals, 'any', 3000));
      expect(r.equity).toBeCloseTo(1 / (rivals + 1), 10);
      expect(r.tie).toBe(1);
      expect(r.win).toBe(0);
    }
  });

  it('es determinista con la misma semilla', () => {
    const a = simulateEquity(req('As Ks', 'Qs 7s 3d', 2));
    const b = simulateEquity(req('As Ks', 'Qs 7s 3d', 2));
    expect(a.equity).toBe(b.equity);
  });

  it('AA contra una mano aleatoria ronda 85 %', () => {
    const r = simulateEquity(req('As Ad', '', 1, 'any', 40000));
    expect(r.equity).toBeGreaterThan(0.83);
    expect(r.equity).toBeLessThan(0.87);
  });

  it('AKs contra un par de reinas ronda 46 %', () => {
    const r = simulateEquity(req('As Ks', '', 1, 'QQ', 40000));
    expect(r.equity).toBeGreaterThan(0.44);
    expect(r.equity).toBeLessThan(0.48);
  });

  it('en el river contra un rival el cálculo es exacto', () => {
    const r = simulateEquity(req('Ah Kh', '2h 7h 9h Jc 3d', 1));
    expect(r.exact).toBe(true);
    expect(r.total).toBe(liveRangeCombos('any', parseCards('Ah Kh 2h 7h 9h Jc 3d')).length);
    expect(r.equity).toBe(1); // color al as: nadie puede ganarle ni empatar
  });

  it('un rango más fuerte baja la equidad', () => {
    const weak = simulateEquity(req('Td 9d', '', 1, 'any'));
    const strong = simulateEquity(req('Td 9d', '', 1, RANGE_PRESETS[2].notation));
    expect(strong.equity).toBeLessThan(weak.equity - 0.1);
  });

  it('avisa si el rango no alcanza para tantos rivales', () => {
    expect(() => simulateEquity(req('As Ad', '', 3, 'AA', 2000))).toThrow(EquityError);
  });

  it('rechaza cartas repetidas', () => {
    expect(() => simulateEquity(req('As Ad', 'As 7c 2d', 1))).toThrow(/repetidas/);
  });
});
