import { describe, expect, it } from 'vitest';
import { parseCards } from '../../src/core/cards';
import { simulateEquity } from '../../src/core/equity';
import { compareProfiles, decide } from '../../src/core/decision';
import { legalActions, potOdds } from '../../src/core/betting';
import { defaultInput, SCENARIOS, scenarioInput } from '../../src/core/scenarios';
import { validateHand } from '../../src/core/validation';
import { HandInput, EquitySnapshot } from '../../src/core/types';

function hand(over: Partial<HandInput> & { heroText: string; boardText: string }): HandInput {
  const { heroText, boardText, ...rest } = over;
  const h = parseCards(heroText), b = parseCards(boardText);
  return { ...defaultInput(), ...rest, hero: [h[0], h[1]], board: [0, 1, 2, 3, 4].map((i) => b[i] ?? null) };
}

function analyze(input: HandInput, samples = 20000) {
  const { issues, hand: valid } = validateHand(input);
  expect(issues).toEqual([]);
  const eq = simulateEquity({ hero: valid!.hero, board: valid!.board, rivals: input.rivals, rangeNotation: valid!.rangeNotation, samples, seed: 11 });
  return { valid: valid!, eq: eq as EquitySnapshot };
}

describe('validación', () => {
  it('detecta cartas duplicadas', () => {
    const i = hand({ heroText: 'As Kd', boardText: 'As 7c 2d' });
    expect(validateHand(i).issues.some((x) => /repetidas/.test(x.message))).toBe(true);
  });
  it('detecta flop incompleto', () => {
    const i = hand({ heroText: 'As Kd', boardText: '7c 2d' });
    expect(validateHand(i).issues.some((x) => /flop está incompleto/.test(x.message))).toBe(true);
    expect(validateHand(i).hand).toBeNull();
  });
  it('detecta river sin turn', () => {
    const i = { ...hand({ heroText: 'As Kd', boardText: '7c 2d 9h' }), board: [26, 1, 2, null, 40] };
    expect(validateHand(i).issues.some((x) => /primero cargá el turn/.test(x.message))).toBe(true);
  });
  it('detecta campos inválidos', () => {
    const base = hand({ heroText: 'As Kd', boardText: '' });
    const bad = (o: Partial<HandInput>) => validateHand({ ...base, ...o }).issues.map((x) => x.field);
    expect(bad({ pot: NaN })).toContain('pot');
    expect(bad({ pot: -5 })).toContain('pot');
    expect(bad({ facing: 'check', toCall: 20 })).toContain('toCall');
    expect(bad({ facing: 'bet', toCall: 0 })).toContain('toCall');
    expect(bad({ facing: 'bet', toCall: 500, pot: 100 })).toContain('toCall');
    expect(bad({ stack: -1 })).toContain('stack');
    expect(bad({ bigBlind: 0 })).toContain('bigBlind');
    expect(bad({ rivals: 9 })).toContain('rivals');
    expect(bad({ rangeId: 'custom', rangeNotation: 'XYZ' })).toContain('range');
    expect(bad({ rivals: 2, playersBehind: 3 })).toContain('playersBehind');
  });
  it('falta una carta propia', () => {
    const i = { ...defaultInput(), hero: [12, null] };
    expect(validateHand(i).issues[0].field).toBe('hero');
  });
});

describe('precio de igualar y legalidad', () => {
  it('umbral = costo ÷ (bote + costo)', () => {
    const o = potOdds(hand({ heroText: 'As Kd', boardText: '', facing: 'bet', pot: 150, toCall: 50 }));
    expect(o.threshold).toBeCloseTo(50 / 200);
  });
  it('igualar all-in por menos excluye las fichas que no podés cubrir', () => {
    const o = potOdds(hand({ heroText: 'As Kd', boardText: '', facing: 'allin', pot: 300, toCall: 200, stack: 50 }));
    // El rival apostó 200, solo cubrís 50: se excluyen 150. Bote disputable = 150.
    expect(o.allInForLess).toBe(true);
    expect(o.callAmount).toBe(50);
    expect(o.excluded).toBe(150);
    expect(o.threshold).toBeCloseTo(50 / (150 + 50));
  });
  it('con botes secundarios el umbral queda no disponible', () => {
    const o = potOdds(hand({ heroText: 'As Kd', boardText: '', facing: 'bet', pot: 300, toCall: 100, sidePots: true, rivals: 2 }));
    expect(o.threshold).toBeNull();
    expect(o.unavailableReason).toMatch(/botes secundarios/);
  });
  it('no se puede subir si el único rival está all-in', () => {
    const l = legalActions(hand({ heroText: 'As Kd', boardText: '', facing: 'allin', pot: 300, toCall: 100, rivals: 1 }), 'preflop');
    expect(l.aggressive.status).toBe('illegal');
    expect(l.canCheck).toBe(false);
  });
  it('no se puede subir sin fichas para superar lo que hay que igualar', () => {
    const l = legalActions(hand({ heroText: 'As Kd', boardText: '2c 3c 4d', facing: 'bet', pot: 300, toCall: 100, stack: 100 }), 'flop');
    expect(l.aggressive.status).toBe('illegal');
  });
  it('sin stack la subida queda sin evaluar', () => {
    const l = legalActions(hand({ heroText: 'As Kd', boardText: '2c 3c 4d', facing: 'bet', pot: 300, toCall: 100, stack: null }), 'flop');
    expect(l.aggressive.status).toBe('unknown');
  });
  it('subida mínima = apuesta vigente + último incremento', () => {
    const l = legalActions(hand({ heroText: 'As Kd', boardText: '2c 3c 4d', facing: 'bet', pot: 200, toCall: 60, stack: 1000, bigBlind: 10 }), 'flop');
    expect(l.aggressive).toMatchObject({ kind: 'raise', status: 'legal', minTotal: 120, maxTotal: 1000 });
  });
  it('preflop con opción de la ciega grande la acción agresiva es subir', () => {
    const l = legalActions(hand({ heroText: 'As Kd', boardText: '', facing: 'check', pot: 30, toCall: 0, committed: 10, bigBlind: 10, stack: 990, position: 'BB' }), 'preflop');
    expect(l.aggressive).toMatchObject({ kind: 'raise', minTotal: 20, maxTotal: 1000 });
  });
});

describe('decisiones de aceptación', () => {
  it('mano débil sin apuesta → PASAR (en todos los perfiles)', () => {
    const input = scenarioInput(SCENARIOS.find((s) => s.id === 'debil-pasa')!);
    const { valid, eq } = analyze(input);
    for (const d of compareProfiles(input, valid, eq)) expect(d.action).toBe('PASAR');
  });

  it('mano débil frente a una apuesta en el river → RETIRARTE', () => {
    const input = scenarioInput(SCENARIOS.find((s) => s.id === 'river-retira')!);
    const { valid, eq } = analyze(input);
    expect(eq.equity).toBeLessThan(0.33);
    for (const d of compareProfiles(input, valid, eq)) {
      expect(d.action).toBe('RETIRARTE');
      expect(d.thresholdMode).toBe('direct');
    }
  });

  it('all-in con equidad superior al precio y acción cerrada → IGUALAR', () => {
    const input = scenarioInput(SCENARIOS.find((s) => s.id === 'allin-iguala')!);
    const { valid, eq } = analyze(input);
    for (const d of compareProfiles(input, valid, eq)) {
      expect(d.action).toBe('IGUALAR');
      expect(d.thresholdMode).toBe('direct');
      expect(d.headline).toBe('Poné 60 fichas para seguir');
      expect(d.nextStreetNote).toMatch(/no hay más apuestas/);
    }
  });

  it('cambiar de perfil usa la misma equidad y cambia la decisión', () => {
    const input = scenarioInput(SCENARIOS.find((s) => s.id === 'semifarol')!);
    const { valid, eq } = analyze(input);
    const [cons, , agr] = compareProfiles(input, valid, eq);
    expect(cons.action).toBe('PASAR');
    expect(agr.action).toBe('APOSTAR');
    expect(agr.reason).toMatch(/Semifarol/);
  });

  it('el escenario de valor fino diferencia a la Conservadora', () => {
    const input = scenarioInput(SCENARIOS.find((s) => s.id === 'valor-fino')!);
    const { valid, eq } = analyze(input);
    const [cons, bal, agr] = compareProfiles(input, valid, eq);
    expect(cons.action).toBe('PASAR');
    expect(bal.action).toBe('APOSTAR');
    expect(agr.action).toBe('APOSTAR');
  });

  it('no semifarolea contra varios rivales', () => {
    const input = { ...scenarioInput(SCENARIOS.find((s) => s.id === 'semifarol')!), rivals: 3 };
    const { valid, eq } = analyze(input);
    expect(decide(input, valid, eq, 'agresiva').action).toBe('PASAR');
  });

  it('no propone subir si el único rival está all-in', () => {
    const input = hand({ heroText: 'Ah Ad', boardText: 'Kc 8s 3h', facing: 'allin', pot: 900, toCall: 400, stack: 2000 });
    const { valid, eq } = analyze(input);
    for (const id of ['conservadora', 'equilibrada', 'agresiva'] as const) expect(decide(input, valid, eq, id).action).toBe('IGUALAR');
  });

  it('sin stack mantiene una acción legal y explica el dato faltante', () => {
    const input = hand({ heroText: 'Ah Ad', boardText: 'Kc 8s 3h', facing: 'check', pot: 100, toCall: 0, stack: null });
    const { valid, eq } = analyze(input);
    const d = decide(input, valid, eq, 'equilibrada');
    expect(d.action).toBe('PASAR');
    expect(d.missing.join(' ')).toMatch(/stack/);
  });

  it('apuesta con monto concreto dentro de los límites', () => {
    const input = hand({ heroText: 'Ah Ad', boardText: 'Kc 8s 3h', facing: 'check', pot: 60, toCall: 0, stack: 1000, bigBlind: 10 });
    const { valid, eq } = analyze(input);
    const d = decide(input, valid, eq, 'equilibrada');
    expect(d.action).toBe('APOSTAR');
    expect(d.amount!.added).toBe(40);
    expect(d.headline).toBe('Abrí con 40 fichas');
  });

  it('subida indica el total y las fichas adicionales', () => {
    const input = hand({ heroText: 'Kc Kd', boardText: 'Ks 8s 3h', facing: 'bet', pot: 100, toCall: 40, stack: 1000, bigBlind: 10 });
    const { valid, eq } = analyze(input);
    const d = decide(input, valid, eq, 'equilibrada');
    expect(d.action).toBe('SUBIR');
    expect(d.headline).toBe('Subí la apuesta total a 120 fichas');
    expect(d.amountNote).toMatch(/total/);
  });

  it('igualar all-in por menos', () => {
    const input = hand({ heroText: 'Ah Ad', boardText: 'Kc 8s 3h', facing: 'allin', pot: 700, toCall: 500, stack: 120 });
    const { valid, eq } = analyze(input);
    const d = decide(input, valid, eq, 'equilibrada');
    expect(d.action).toBe('IGUALAR');
    expect(d.headline).toMatch(/120 fichas restantes \(all-in\)/);
  });

  it('el ejemplo interactivo produce una recomendación con monto', () => {
    const input = scenarioInput(SCENARIOS[0]);
    const { valid, eq } = analyze(input);
    const d = decide(input, valid, eq, 'equilibrada');
    expect(['IGUALAR', 'SUBIR']).toContain(d.action);
    expect(d.amount?.added).toBeGreaterThan(0);
    expect(d.nextStreetNote ?? '').not.toBe('');
  });

  it('todos los escenarios son válidos', () => {
    for (const s of SCENARIOS) expect(validateHand(scenarioInput(s)).issues).toEqual([]);
  });
});
