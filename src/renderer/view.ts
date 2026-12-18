import { Card, RANK_CHARS, SUITS, cardSpoken, rankIndex, suitIndex } from '../core/cards';
import type { Decision, HandFacts } from '../core/decision';
import type { HistoryEntry } from '../core/persistence';
import { PROFILES } from '../core/strategy/profiles';
import type { ActionKind, EquitySnapshot, HandInput } from '../core/types';

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const pct = (x: number, digits = 1): string =>
  (x * 100).toLocaleString('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' %';

export const chips = (n: number): string => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });

export const ACTION_ICON: Record<ActionKind, string> = {
  PASAR: '✓', IGUALAR: '=', RETIRARTE: '✕', APOSTAR: '↑', SUBIR: '⇑',
};

export function cardFace(card: Card): string {
  const r = RANK_CHARS[rankIndex(card)];
  const s = SUITS[suitIndex(card)];
  return `<span class="face"><span class="rank s-${s.id}">${r === 'T' ? '10' : r}</span><span class="suit s-${s.id}" aria-hidden="true">${s.symbol}</span></span>`;
}

export function cardInline(card: Card | null): string {
  if (card === null) return '·';
  const r = RANK_CHARS[rankIndex(card)];
  const s = SUITS[suitIndex(card)];
  return `<span class="s-${s.id === 's' ? 'x' : s.id}" title="${esc(cardSpoken(card))}">${r === 'T' ? '10' : r}${s.symbol}</span>`;
}

export interface ResultContext {
  equity: EquitySnapshot;
  facts: HandFacts;
  rangeLabel: string;
  rangeNotation: string;
  input: HandInput;
}

export function actionPill(a: ActionKind): string {
  return `<span class="pill act-${a}"><span aria-hidden="true">${ACTION_ICON[a]}</span> ${a}</span>`;
}

export function renderDecision(d: Decision, ctx: ResultContext): string {
  const { equity, facts } = ctx;
  const eqText = equity.exact ? `${pct(equity.equity)}` : `${pct(equity.equity)}`;
  const eqSub = equity.exact
    ? 'cálculo exacto'
    : `± ${pct(Math.max(equity.stdError * 1.96, 0.001))} · ${equity.total.toLocaleString('es-AR')} repartos`;
  let thrText: string, thrSub: string;
  if (ctx.input.facing === 'check') {
    thrText = 'Gratis'; thrSub = 'podés pasar sin poner fichas';
  } else if (d.threshold === null) {
    thrText = 'No disponible'; thrSub = 'botes secundarios: faltan datos por bote';
  } else {
    thrText = pct(d.threshold);
    thrSub = d.thresholdMode === 'direct' ? 'precio de igualar (aplica directo)' : 'precio de igualar (referencia)';
  }
  const parts: string[] = [];
  parts.push(`
    <div class="verdict act-${d.action}" data-action="${d.action}">
      <div class="act"><span class="icon" aria-hidden="true">${ACTION_ICON[d.action]}</span><span>${d.action}</span></div>
      <div class="headline">${esc(d.headline)}</div>
      ${d.amountNote ? `<div class="amount-note">${esc(d.amountNote)}</div>` : ''}
    </div>
    <p class="reason">${esc(d.reason)}</p>`);
  if (d.close) {
    parts.push(`<div class="callout close" data-testid="close"><b><span aria-hidden="true">⚠</span> Decisión ajustada</b>${esc(d.flipNote ?? '')}</div>`);
  }
  if (d.alternative) {
    parts.push(`<div class="callout alt"><b>Alternativa: ${actionPill(d.alternative.action)}</b>${esc(capitalize(d.alternative.condition))}</div>`);
  }
  for (const m of d.missing) parts.push(`<div class="callout missing"><b><span aria-hidden="true">ℹ</span> Falta un dato</b>${esc(m)}</div>`);
  if (d.nextStreetNote) parts.push(`<div class="callout next"><span aria-hidden="true">→</span> ${esc(d.nextStreetNote)}</div>`);

  const draws = facts.stage === 'preflop' || facts.stage === 'river' ? '—' : facts.draws.labels.length ? facts.draws.labels.join(' · ') : 'Ninguno';
  const notes = [...(d.referenceNote ? [d.referenceNote] : []), ...d.notes];
  parts.push(`
    <div class="metrics">
      <div class="metric"><strong data-testid="equity">${eqText}</strong><small>Equidad estimada<br>${eqSub}</small></div>
      <div class="metric"><strong data-testid="threshold">${thrText}</strong><small>Mínimo para igualar<br>${thrSub}</small></div>
    </div>
    <details class="detail" open>
      <summary>Detalle</summary>
      <dl>
        <dt>Etapa</dt><dd>${esc(stageName(facts.stage))}</dd>
        <dt>Mano formada</dt><dd>${esc(facts.madeHand)}</dd>
        <dt>Proyectos</dt><dd>${esc(draws)}</dd>
        <dt>Rango rival</dt><dd><b>${esc(ctx.rangeLabel)}</b> · ${ctx.input.rivals} rival${ctx.input.rivals > 1 ? 'es' : ''} · ${equity.liveCombos} combinaciones posibles<br><small>${esc(ctx.rangeNotation === 'any' ? 'Todas las manos' : ctx.rangeNotation)}</small></dd>
        <dt>Resultados</dt><dd>Ganás ${pct(equity.win)} · empatás ${pct(equity.tie)} (la equidad suma tu parte de cada empate)</dd>
        ${d.requiredEquity !== null ? `<dt>Exigencia del perfil</dt><dd>${pct(d.requiredEquity)} (${esc(PROFILES[d.profileId].name)})</dd>` : ''}
      </dl>
      ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    </details>`);
  return parts.join('');
}

export function renderCompare(decisions: Decision[], current: string, equity: EquitySnapshot): string {
  const rows = decisions.map((d) => `
    <tr class="${d.profileId === current ? 'current' : ''}" data-profile="${d.profileId}">
      <td><b>${esc(PROFILES[d.profileId].name)}</b>${d.profileId === current ? '<br><small>(elegida)</small>' : ''}</td>
      <td>${actionPill(d.action)}${d.close ? '<br><small>⚠ ajustada</small>' : ''}</td>
      <td>${esc(d.headline)}<br><small>${esc(d.reason)}</small></td>
    </tr>`).join('');
  const distinct = new Set(decisions.map((d) => d.action)).size;
  return `
    <table class="compare" aria-label="Comparación de estrategias">
      <thead><tr><th>Perfil</th><th>Acción</th><th>Por qué</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="same-equity">Los tres perfiles usan la misma equidad (${pct(equity.equity)}); solo cambian sus exigencias.
    ${distinct > 1 ? 'En esta mano los perfiles no coinciden.' : 'En esta mano los tres coinciden.'}</p>`;
}

export function renderHistoryItem(e: HistoryEntry): string {
  const date = new Date(e.date).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  const facing = e.input.facing === 'check' ? 'podía pasar' : e.input.facing === 'bet' ? `enfrentaba ${chips(e.input.toCall)}` : `all-in de ${chips(e.input.toCall)}`;
  return `
    <article class="history-item" data-id="${esc(e.id)}">
      <div>
        <div class="cards">${e.input.hero.map(cardInline).join(' ')} <span class="meta">|</span> ${e.input.board.filter((c) => c !== null).map(cardInline).join(' ') || '<span class="meta">sin mesa</span>'}</div>
        <div class="meta">${esc(date)} · ${esc(e.stage)} · ${e.input.rivals} rival${e.input.rivals > 1 ? 'es' : ''} · bote ${chips(e.input.pot)} · ${esc(facing)}</div>
        <div class="meta">Equidad ${pct(e.equity)} · ${esc(e.rangeLabel)} · ${esc(PROFILES[e.input.strategy].name)} → ${actionPill(e.action)} ${esc(e.headline)}</div>
      </div>
      <div class="actions">
        <button class="btn btn-small" data-reopen="${esc(e.id)}">Reabrir</button>
        <button class="btn btn-small btn-icon" data-delete="${esc(e.id)}" aria-label="Borrar esta mano" title="Borrar">✕</button>
      </div>
    </article>`;
}

const stageName = (s: string) => ({ preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' })[s] ?? s;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
