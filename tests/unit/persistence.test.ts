import { describe, expect, it } from 'vitest';
import { makeHistoryFile, mergeHistory, parseHistory, sanitizePreferences, HistoryEntry } from '../../src/core/persistence';
import { defaultInput } from '../../src/core/scenarios';
import { JobTracker, equityKey } from '../../src/core/jobs';

const entry = (id: string, date: string): HistoryEntry => ({
  id, date, input: { ...defaultInput(), hero: [12, 11] }, equity: 0.5, win: 0.4, tie: 0.2, total: 1000, stdError: 0.01,
  exact: false, liveCombos: 1225, threshold: 0.25, rangeLabel: 'Aleatorio', stage: 'Preflop', madeHand: 'AK', action: 'IGUALAR', headline: 'Poné 50 fichas para seguir',
});

describe('historial', () => {
  it('exporta e importa sin pérdidas', () => {
    const file = JSON.parse(JSON.stringify(makeHistoryFile([entry('a', '2026-01-01T10:00:00Z')])));
    const { entries, rejected } = parseHistory(file);
    expect(rejected).toBe(0);
    expect(entries[0]).toEqual(entry('a', '2026-01-01T10:00:00Z'));
  });
  it('descarta entradas inválidas', () => {
    const { entries, rejected } = parseHistory({ entries: [entry('a', '2026-01-01T10:00:00Z'), { id: 1 }, { ...entry('b', 'x'), date: 'no-fecha' }] });
    expect(entries).toHaveLength(1);
    expect(rejected).toBe(2);
  });
  it('rechaza archivos que no son historial', () => {
    expect(() => parseHistory({ foo: 1 })).toThrow(/formato/);
  });
  it('une historiales sin duplicados y ordena por fecha', () => {
    const m = mergeHistory([entry('a', '2026-01-01T10:00:00Z')], [entry('a', '2026-01-01T10:00:00Z'), entry('b', '2026-02-01T10:00:00Z')]);
    expect(m.map((e) => e.id)).toEqual(['b', 'a']);
  });
  it('preferencias inválidas vuelven a valores por defecto', () => {
    expect(sanitizePreferences({ strategy: 'loca', precision: 'x' })).toEqual({ strategy: 'equilibrada', precision: 'normal', lastInput: null });
  });
});

describe('invalidación de trabajos', () => {
  it('un resultado de un trabajo invalidado no es vigente', () => {
    const t = new JobTracker();
    const job = t.start();
    expect(t.isCurrent(job)).toBe(true);
    t.invalidate(); // el usuario cambió una carta
    expect(t.isCurrent(job)).toBe(false);
    expect(t.finish(job)).toBe(false);
    const next = t.start();
    expect(t.finish(next)).toBe(true);
  });
  it('la clave de equidad ignora bote y estrategia', () => {
    expect(equityKey([1, 2], [3, 4, 5], 1, 'any', 1000)).toBe(equityKey([1, 2], [3, 4, 5], 1, 'any', 1000));
    expect(equityKey([1, 2], [3, 4, 5], 1, 'any', 1000)).not.toBe(equityKey([1, 2], [3, 4, 6], 1, 'any', 1000));
  });
});
