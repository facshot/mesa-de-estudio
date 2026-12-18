import { Card } from './cards';
import { Category, categoryOf, describeScore, evaluate } from './evaluator';
import { detectDraws, DrawInfo } from './draws';
import { clampTotal, currentBetOf, fmt, legalActions, LegalActions, potOdds, PotOdds } from './betting';
import { PROFILES, StrategyProfile } from './strategy/profiles';
import { ActionKind, EquitySnapshot, HandInput, POSITIONS, ProfileId, Stage } from './types';
import type { ValidHand } from './validation';

export interface Amount {
  /** Fichas que tenés que agregar ahora. */
  added: number;
  /** Total al que queda la apuesta en la ronda (solo apuestas/subidas). */
  total?: number;
  allIn: boolean;
}

export interface Alternative {
  action: ActionKind;
  condition: string;
}

export type ThresholdMode = 'direct' | 'reference' | 'free' | 'unavailable';

export interface Decision {
  profileId: ProfileId;
  action: ActionKind;
  headline: string;
  reason: string;
  amount?: Amount;
  /** Aclara si el monto es total o fichas adicionales. */
  amountNote?: string;
  close: boolean;
  flipNote?: string;
  alternative?: Alternative;
  /** Datos que faltan para evaluar otra acción. */
  missing: string[];
  notes: string[];
  thresholdMode: ThresholdMode;
  threshold: number | null;
  /** Equidad que el perfil exige para la frontera relevante. */
  requiredEquity: number | null;
  nextStreetNote?: string;
  /** Explicación del uso de la equidad cuando quedan apuestas. */
  referenceNote?: string;
}

export interface HandFacts {
  stage: Stage;
  madeHand: string;
  madeCategory: Category | null;
  /** Tus cartas aportan a la mano formada (no es solo la mesa). */
  heroContributes: boolean;
  draws: DrawInfo;
}

const pctText = (x: number) => (x * 100).toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' %';
const NEXT_STREET: Record<Stage, string> = { preflop: 'el flop', flop: 'el turn', turn: 'el river', river: '' };

export function handFacts(hero: Card[], board: Card[], stage: Stage): HandFacts {
  if (board.length === 0) {
    return { stage, madeHand: preflopLabel(hero), madeCategory: null, heroContributes: true, draws: detectDraws(hero, board) };
  }
  const score = evaluate([...hero, ...board]);
  const cat = categoryOf(score);
  const boardCat = categoryOf(evaluate(board));
  const heroContributes = cat > boardCat || (cat === boardCat && board.length === 5 && score > evaluate(board) && cat >= Category.Straight);
  return { stage, madeHand: describeScore(score), madeCategory: cat, heroContributes, draws: detectDraws(hero, board) };
}

function preflopLabel(hero: Card[]): string {
  const r = hero.map((c) => c % 13).sort((a, b) => b - a);
  const chars = '23456789TJQKA';
  if (r[0] === r[1]) return `Par en mano (${chars[r[0]]}${chars[r[1]]})`;
  const suited = Math.floor(hero[0] / 13) === Math.floor(hero[1] / 13);
  return `${chars[r[0]]}${chars[r[1]]} ${suited ? 'del mismo palo' : 'de distinto palo'}`;
}

function positionShift(input: HandInput, profile: StrategyProfile): number {
  const group = POSITIONS.find((p) => p.id === input.position)?.group;
  if (group === 'tardia') return -profile.positionAdjust;
  if (group === 'temprana' || group === 'ciegas') return profile.positionAdjust;
  return 0;
}

export function valueBar(k: number, input: HandInput, profile: StrategyProfile): number {
  const fair = 1 / (input.rivals + 1);
  return Math.min(0.97, fair + k * (1 - fair) + positionShift(input, profile) + profile.multiwayPenalty * (input.rivals - 1));
}

function semiBluffOk(input: HandInput, facts: HandFacts, eq: number, profile: StrategyProfile): boolean {
  const sb = profile.semiBluff;
  return (
    sb.enabled &&
    (facts.stage === 'flop' || facts.stage === 'turn') &&
    facts.draws.outs >= sb.minOuts &&
    eq >= sb.minEquity &&
    input.rivals <= sb.maxRivals &&
    input.facing !== 'allin'
  );
}

/** Calcula la decisión de un perfil. La equidad viene dada: cambiar de perfil no vuelve a simular. */
export function decide(input: HandInput, hand: ValidHand, equity: EquitySnapshot, profileId: ProfileId): Decision {
  const profile = PROFILES[profileId];
  const facts = handFacts(hand.hero, hand.board, hand.stage);
  const legal = legalActions(input, hand.stage);
  const odds = potOdds(input);
  return input.facing === 'check'
    ? decideCheck(input, facts, legal, odds, equity, profile)
    : decideFacing(input, facts, legal, odds, equity, profile);
}

function band(profile: StrategyProfile, equity: EquitySnapshot): number {
  return Math.max(profile.closeBand, 2 * equity.stdError);
}

function aggressiveAmount(
  legal: LegalActions, input: HandInput, desiredTotal: number,
): { amount: Amount; headline: string; amountNote: string } {
  const a = legal.aggressive;
  const { total, allIn } = clampTotal(desiredTotal, a.minTotal!, a.maxTotal!);
  const added = total - input.committed;
  if (a.kind === 'bet') {
    return {
      amount: { added, total, allIn },
      headline: allIn ? `Apostá todas tus fichas (${fmt(added)})` : `Abrí con ${fmt(added)} fichas`,
      amountNote: `Ponés ${fmt(added)} fichas en el bote${allIn ? ' (all-in)' : ''}.`,
    };
  }
  return {
    amount: { added, total, allIn },
    headline: allIn ? `Subí all-in: apuesta total ${fmt(total)} fichas` : `Subí la apuesta total a ${fmt(total)} fichas`,
    amountNote: `${fmt(total)} es el total al que sube la apuesta en esta ronda; agregás ${fmt(added)} fichas${input.committed > 0 ? ` además de las ${fmt(input.committed)} que ya pusiste` : ''}.`,
  };
}

function decideCheck(
  input: HandInput, facts: HandFacts, legal: LegalActions, _odds: PotOdds, equity: EquitySnapshot, p: StrategyProfile,
): Decision {
  const eq = equity.equity;
  const bar = valueBar(p.valueBetK, input, p);
  const madeOk = !p.requireMadeHandForValue || facts.stage === 'preflop' || facts.heroContributes;
  const wantsValue = eq >= bar && madeOk;
  const wantsSemi = !wantsValue && semiBluffOk(input, facts, eq, p);
  const agg = legal.aggressive;
  const missing: string[] = [];
  const notes = [...legal.notes];
  const verb = agg.kind === 'bet' ? 'APOSTAR' : 'SUBIR';
  const next = NEXT_STREET[facts.stage];
  const nextStreetNote = next ? `Si pasás y todos pasan, vas a ver ${next}.` : 'Si pasás y todos pasan, se muestran las cartas.';
  const base = {
    profileId: p.id, missing, notes, thresholdMode: 'free' as ThresholdMode, threshold: 0, close: false,
  };

  if ((wantsValue || wantsSemi) && agg.status === 'legal') {
    const fraction = wantsValue ? p.betFraction : p.semiBluff.betFraction;
    const desired = agg.kind === 'bet' ? input.pot * fraction : agg.currentBet * p.raiseMultiplier + input.pot * 0.25;
    const sized = aggressiveAmount(legal, input, desired);
    const close = wantsValue && Math.abs(eq - bar) <= band(p, equity);
    const d: Decision = {
      ...base,
      action: verb,
      headline: sized.headline,
      amount: sized.amount,
      amountNote: sized.amountNote,
      reason: wantsValue
        ? `Tu equidad (${pctText(eq)}) supera el ${pctText(bar)} que este perfil pide para ${verb === 'APOSTAR' ? 'apostar' : 'subir'} por valor: manos peores pueden pagarte.`
        : `Semifarol: tu ${facts.draws.labels[0]?.toLowerCase() ?? 'proyecto'} suma ≈ ${facts.draws.outs} salidas. Podés ganar ya si el rival se retira o mejorar en la próxima carta.`,
      requiredEquity: wantsValue ? bar : p.semiBluff.minEquity,
      close,
      nextStreetNote: next ? `Si te pagan, vas a ver ${next}.` : undefined,
    };
    if (close) {
      d.flipNote = `Tu equidad está a menos de ${pctText(band(p, equity))} del mínimo para apostar por valor. Si el rival solo sigue con manos mejores que el rango supuesto, conviene pasar.`;
      d.alternative = { action: 'PASAR', condition: `si creés que solo te van a pagar manos que te ganan (tu equidad real quedaría por debajo de ${pctText(bar)}).` };
    }
    return d;
  }

  if ((wantsValue || wantsSemi) && agg.status === 'unknown') missing.push(`${agg.reason} Con ese dato se puede evaluar ${verb === 'APOSTAR' ? 'una apuesta' : 'una subida'}.`);

  const close = Math.abs(eq - bar) <= band(p, equity) && madeOk;
  const d: Decision = {
    ...base,
    action: 'PASAR',
    headline: 'Seguí en la mano sin poner fichas',
    reason: wantsValue || wantsSemi
      ? `${verb === 'APOSTAR' ? 'Apostar' : 'Subir'} sería razonable, pero faltan datos para validar el tamaño. Pasar es legal y no cuesta fichas.`
      : !madeOk && eq >= bar
        ? 'Tu equidad es buena, pero tus cartas no forman una mano propia: es difícil que manos peores te paguen. Pasar no cuesta nada.'
        : `Tu equidad (${pctText(eq)}) no alcanza el ${pctText(bar)} que este perfil pide para apostar por valor, y pasar no cuesta nada.`,
    requiredEquity: bar,
    close,
    nextStreetNote,
  };
  if (close && agg.status === 'legal') {
    d.flipNote = `Estás cerca del mínimo para apostar (${pctText(bar)}). Si creés que manos peores te pagarían seguido, apostar pasa a ser razonable.`;
    d.alternative = { action: verb, condition: `si esperás que te paguen manos peores; con este perfil, a partir de ${pctText(bar)} de equidad.` };
  } else if (wantsSemi && agg.status === 'unknown') {
    d.alternative = { action: verb, condition: 'como semifarol, si cargás tu stack y la apuesta mínima y se confirma que es legal.' };
  }
  return d;
}

function decideFacing(
  input: HandInput, facts: HandFacts, legal: LegalActions, odds: PotOdds, equity: EquitySnapshot, p: StrategyProfile,
): Decision {
  const eq = equity.equity;
  const missing: string[] = [];
  const notes: string[] = [];
  const closes = input.playersBehind === 0;
  const runout = (input.facing === 'allin' && input.rivals === 1) || odds.allInForLess || (input.stack !== null && input.stack === odds.callAmount);
  const noMoreBetting = closes && (facts.stage === 'river' || runout);
  const T = odds.threshold;
  let mode: ThresholdMode;
  let required: number;
  let referenceNote: string | undefined;

  if (T === null) {
    mode = 'unavailable';
    required = p.sidePotCallEquity;
    notes.push(`${odds.unavailableReason} Se usa una referencia aproximada del perfil (${pctText(required)}).`);
  } else if (noMoreBetting) {
    mode = 'direct';
    required = T + p.callMarginClosed;
  } else {
    mode = 'reference';
    let adj = p.callMarginOpen + positionShift(input, p) * 0.5;
    const deep = input.stack !== null && input.stack >= odds.callAmount * 4;
    const impliedOk = facts.draws.strong && (facts.stage === 'flop' || facts.stage === 'turn') && deep && !runout;
    if (impliedOk && p.impliedOddsBonus > 0) {
      adj -= facts.stage === 'turn' ? p.impliedOddsBonus / 2 : p.impliedOddsBonus;
      notes.push('Con un proyecto fuerte y fichas detrás, si completás podés cobrar más en las próximas calles (pagos implícitos).');
    }
    required = Math.max(0, T + adj);
    referenceNote = closes
      ? 'Todavía quedan calles con apuestas: la equidad de showdown es una referencia, no una garantía. El perfil ajusta el mínimo por eso.'
      : 'Otros jugadores pueden actuar después de vos (subir o igualar): la equidad de showdown es una referencia y el perfil exige margen extra.';
  }

  const agg = legal.aggressive;
  const rBar = valueBar(p.raiseK, input, p);
  const madeOk = !p.requireMadeHandForValue || facts.stage === 'preflop' || facts.heroContributes;
  const wantsValueRaise = eq >= rBar && madeOk && eq >= required;
  const wantsSemi = !wantsValueRaise && semiBluffOk(input, facts, eq, p) && eq >= required - 0.12;
  const next = NEXT_STREET[facts.stage];
  const callNext = noMoreBetting
    ? facts.stage === 'river' ? 'Si igualás, se muestran las cartas.' : 'Si igualás, no hay más apuestas: se reparten las cartas que faltan hasta el river.'
    : closes ? `Si igualás y se cierra la ronda, vas a ver ${next}.` : 'Si igualás, todavía pueden actuar otros jugadores antes de cerrar la ronda.';
  const base = { profileId: p.id, missing, notes, thresholdMode: mode, threshold: T, referenceNote };

  if ((wantsValueRaise || wantsSemi) && agg.status === 'legal') {
    const desired = agg.currentBet * p.raiseMultiplier;
    const sized = aggressiveAmount(legal, input, desired);
    notes.unshift(...legal.notes); // supuestos sobre la subida mínima: solo importan si se recomienda subir
    const close = wantsValueRaise && Math.abs(eq - rBar) <= band(p, equity);
    const d: Decision = {
      ...base,
      action: 'SUBIR',
      headline: sized.headline,
      amount: sized.amount,
      amountNote: sized.amountNote,
      reason: wantsValueRaise
        ? `Tu equidad (${pctText(eq)}) supera el ${pctText(rBar)} que este perfil pide para subir por valor: vas adelante y hacés crecer el bote.`
        : `Semifarol: con ≈ ${facts.draws.outs} salidas, subir puede hacer que el rival se retire y, si paga, todavía podés mejorar.`,
      requiredEquity: wantsValueRaise ? rBar : required,
      close,
      nextStreetNote: sized.amount.allIn ? 'Si te pagan, no quedan más decisiones: se reparten las cartas que faltan.' : undefined,
    };
    if (close) {
      d.flipNote = `Tu equidad está cerca del mínimo para subir (${pctText(rBar)}). Si el rival solo apuesta con manos fuertes, igualar es más prudente.`;
      d.alternative = { action: 'IGUALAR', condition: `si el rival apuesta solo con manos del rango Fuerte o mejores (tu equidad real quedaría bajo ${pctText(rBar)}).` };
    }
    return d;
  }
  if ((wantsValueRaise || wantsSemi) && agg.status === 'unknown') {
    missing.push(`${agg.reason} Con ese dato se puede evaluar una subida.`);
  }

  if (eq >= required) {
    const added = odds.callAmount;
    const close = Math.abs(eq - required) <= band(p, equity);
    const why = mode === 'direct'
      ? `Tu equidad (${pctText(eq)}) supera el ${pctText(T!)} que exige el precio, y después de igualar nadie más puede apostar.`
      : mode === 'unavailable'
        ? `Tu equidad (${pctText(eq)}) supera la referencia aproximada del perfil para botes secundarios (${pctText(required)}).`
        : `Tu equidad (${pctText(eq)}) supera el ${pctText(required)} que exige este perfil (precio ${pctText(T!)} más el margen por las apuestas que pueden venir).`;
    const d: Decision = {
      ...base,
      action: 'IGUALAR',
      headline: odds.allInForLess ? `Poné tus ${fmt(added)} fichas restantes (all-in) para seguir` : `Poné ${fmt(added)} fichas para seguir`,
      amount: { added, allIn: odds.allInForLess || (input.stack !== null && input.stack === added) },
      amountNote: odds.allInForLess
        ? `Igualás all-in por menos: ponés ${fmt(added)} fichas y disputás un bote de ${fmt(odds.contestablePot + added)}. Las ${fmt(odds.excluded)} fichas rivales que no podés cubrir no cuentan para vos.`
        : `Ponés ${fmt(added)} fichas adicionales.`,
      reason: why,
      requiredEquity: required,
      close,
      nextStreetNote: callNext,
    };
    if (close) {
      d.flipNote = mode === 'direct'
        ? `La diferencia con el precio es chica. Si el rival tiene un rango más fuerte que el supuesto, tu equidad real puede quedar por debajo de ${pctText(required)}.`
        : `Estás cerca del mínimo del perfil (${pctText(required)}). Una apuesta grande en la próxima calle o un rival más fuerte que el supuesto darían vuelta la recomendación.`;
      d.alternative = { action: 'RETIRARTE', condition: `si creés que el rival tiene manos más fuertes que el rango supuesto y tu equidad real baja de ${pctText(required)}.` };
    } else if ((wantsValueRaise || wantsSemi) && agg.status === 'unknown') {
      d.alternative = { action: 'SUBIR', condition: 'si cargás tu stack y la apuesta mínima y se confirma que la subida es legal.' };
    }
    return d;
  }

  const close = Math.abs(eq - required) <= band(p, equity);
  const d: Decision = {
    ...base,
    action: 'RETIRARTE',
    headline: 'Abandoná esta mano',
    reason: mode === 'unavailable'
      ? `Tu equidad (${pctText(eq)}) no llega a la referencia aproximada del perfil para botes secundarios (${pctText(required)}).`
      : `Necesitás ${pctText(required)} para seguir${mode === 'reference' ? ' con este perfil' : ''} y tu equidad estimada es ${pctText(eq)}.`,
    requiredEquity: required,
    close,
  };
  if (close) {
    d.flipNote = `Estás cerca del mínimo (${pctText(required)}). Si el rival apuesta con un rango más amplio (más faroles) que el supuesto, igualar pasa a ser correcto.`;
    d.alternative = { action: 'IGUALAR', condition: `si creés que el rival farolea más de lo supuesto y tu equidad real supera ${pctText(required)}.` };
  }
  if (wantsSemi && agg.status === 'unknown' && !d.alternative) {
    d.alternative = { action: 'SUBIR', condition: 'como semifarol, si cargás tu stack y se confirma que la subida es legal.' };
  }
  return d;
}

export function compareProfiles(input: HandInput, hand: ValidHand, equity: EquitySnapshot): Decision[] {
  return (Object.keys(PROFILES) as ProfileId[]).map((id) => decide(input, hand, equity, id));
}

export { currentBetOf };
