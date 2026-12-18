import { parseCards } from './cards';
import { HandInput } from './types';

export function defaultInput(): HandInput {
  return {
    hero: [null, null],
    board: [null, null, null, null, null],
    rivals: 1,
    position: 'BTN',
    pot: 100,
    toCall: 0,
    facing: 'check',
    stack: 1000,
    bigBlind: 10,
    committed: 0,
    lastRaise: null,
    playersBehind: 0,
    fullBetPlayers: 1,
    sidePots: false,
    actionReopened: true,
    rangeId: 'random',
    rangeNotation: '',
    strategy: 'equilibrada',
    precision: 'normal',
  };
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  input: Partial<HandInput> & { heroText: string; boardText: string };
}

/**
 * Escenarios precargados. «Ejemplo interactivo» conserva la mano del prototipo original
 * (A♠ K♠ en Q♠ 7♠ 3♦, bote 150, falta pagar 50).
 */
export const SCENARIOS: Scenario[] = [
  {
    id: 'ejemplo',
    name: 'Ejemplo interactivo',
    description: 'A♠ K♠ con proyecto de color al as en el flop, frente a una apuesta (mano del prototipo original).',
    input: { heroText: 'As Ks', boardText: 'Qs 7s 3d', pot: 150, toCall: 50, facing: 'bet', rivals: 1, position: 'BTN', stack: 950, bigBlind: 10 },
  },
  {
    id: 'semifarol',
    name: 'Semifarol: los perfiles difieren',
    description: 'Proyecto de color y nadie apostó: la Conservadora pasa, la Agresiva apuesta como semifarol.',
    input: { heroText: 'Jh Th', boardText: '9h 4h 2c', pot: 60, toCall: 0, facing: 'check', rivals: 1, position: 'BTN', rangeId: 'medium', stack: 970, bigBlind: 10 },
  },
  {
    id: 'valor-fino',
    name: 'Valor fino en el turn',
    description: 'Top pair con kicker medio: la Conservadora pasa, la Equilibrada y la Agresiva apuestan por valor.',
    input: { heroText: 'Jd 9c', boardText: 'Jh 7s 4d 2c', pot: 80, toCall: 0, facing: 'check', rivals: 1, position: 'BTN', rangeId: 'medium', stack: 900, bigBlind: 10 },
  },
  {
    id: 'debil-pasa',
    name: 'Mano débil sin apuesta',
    description: 'Sin par ni proyecto y sin apuesta: pasar es gratis.',
    input: { heroText: '7c 2d', boardText: 'Ks Qh 9s', pot: 40, toCall: 0, facing: 'check', rivals: 2, position: 'BB', stack: 500, bigBlind: 10 },
  },
  {
    id: 'river-retira',
    name: 'River débil frente a apuesta',
    description: 'Carta alta en el river frente a una apuesta grande.',
    input: { heroText: '6c 5d', boardText: 'As Kh 9s 8d 2c', pot: 200, toCall: 100, facing: 'bet', rivals: 1, position: 'BB', stack: 600, bigBlind: 10 },
  },
  {
    id: 'allin-iguala',
    name: 'All-in con buen precio',
    description: 'Overpair frente a un all-in chico de un solo rival: la acción queda cerrada.',
    input: { heroText: 'Ah Ad', boardText: 'Kc 8s 3h', pot: 300, toCall: 60, facing: 'allin', rivals: 1, position: 'CO', stack: 800, bigBlind: 10 },
  },
  {
    id: 'empate-mesa',
    name: 'La mesa juega para todos',
    description: 'Escalera real en la mesa: todos empatan y el bote se reparte.',
    input: { heroText: '2c 3d', boardText: 'As Ks Qs Js Ts', pot: 120, toCall: 0, facing: 'check', rivals: 2, position: 'MP', stack: 500, bigBlind: 10 },
  },
];

export function scenarioInput(s: Scenario, base: HandInput = defaultInput()): HandInput {
  const { heroText, boardText, ...rest } = s.input;
  const hero = parseCards(heroText);
  const board = parseCards(boardText);
  return {
    ...base,
    ...defaultInput(),
    strategy: base.strategy,
    precision: base.precision,
    ...rest,
    hero: [hero[0] ?? null, hero[1] ?? null],
    board: [0, 1, 2, 3, 4].map((i) => board[i] ?? null),
  };
}
