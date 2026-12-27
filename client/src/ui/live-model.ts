// Bullroom: regras da tela do modo real. Puro (testável): sem DOM e sem rede.
// A ficha mostra exatamente o que será enviado. Exposição não fecha até ser resolvida.
import type { LiveBrief, LiveExposure, LiveState, LiveTicket } from '../../../shared/core/types';
import { exchangeName } from '../../../shared/core/to-office';
import { tr } from '../../../shared/i18n';

export type Tone = 'gain' | 'loss' | 'zero';

const num = (n: number, locale: string, max = 8) => new Intl.NumberFormat(locale, { maximumFractionDigits: max }).format(n);
const fixed = (n: number, digits: number, locale: string) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');
const signedPct = (n: number, locale: string) => `${n < 0 ? '−' : ''}${fixed(Math.abs(n), 2, locale)}%`;
/** Perda pequena não vira 0,00: abaixo de um centavo, mostra mais casas. */
export const money = (n: number, locale: string) => `${sign(n)}US$ ${fixed(Math.abs(n), n !== 0 && Math.abs(n) < 0.01 ? 4 : 2, locale)}`;
const toneOf = (n: number): Tone => (n > 0 ? 'gain' : n < 0 ? 'loss' : 'zero');

/** Tempo mínimo de leitura antes de poder aprovar. */
export const READ_MS = 1_500;

export interface TicketView {
  title: string;
  route: string;
  rows: Array<{ label: string; value: string }>;
  warning: string;
  seconds: number;
  /** De 1 (acabou de chegar) a 0 (venceu). */
  left: number;
}

export function ticketView(t: LiveTicket, now: number, locale: string): TicketView {
  const remaining = Math.max(0, t.expiresAt - now);
  const timing = { seconds: Math.ceil(remaining / 1000), left: t.expiresAt > t.createdAt ? remaining / (t.expiresAt - t.createdAt) : 0 };
  const buyAt = { label: tr('Compra até'), value: num(t.limitAsk, locale) };
  const sellAt = { label: tr('Vende a partir de'), value: num(t.limitBid, locale) };
  if (t.kind === 'unwind') {
    const [asset] = t.pair.split('/');
    const qty = `${num(t.amount ?? 0, locale)} ${asset}`;
    return {
      title: tr('Desfazer a exposição?'),
      route: t.sellOn
        ? tr('{0}: vende {1} na {2}', [t.pair, qty, exchangeName(t.sellOn)])
        : tr('{0}: compra {1} na {2}', [t.pair, qty, exchangeName(t.buyOn ?? '')]),
      rows: [t.sellOn ? sellAt : buyAt],
      warning: tr('Pode executar só em parte. Tudo continua parado depois disso.'),
      ...timing,
    };
  }
  return {
    title: tr('Aprovar esta ordem?'),
    route: tr('{0}: compra na {1}, vende na {2}', [t.pair, exchangeName(t.buyOn ?? ''), exchangeName(t.sellOn ?? '')]),
    rows: [
      { label: tr('Tamanho'), value: `US$ ${fixed(t.sizeUsd, 2, locale)}` },
      buyAt,
      sellAt,
      { label: tr('Líquido estimado, com as duas taxas'), value: signedPct(t.netPct, locale) },
    ],
    warning: tr('Pode sair pior que o estimado, ou só uma perna sair.'),
    ...timing,
  };
}

export function approveEnabled(t: LiveTicket, now: number): boolean {
  return now - t.createdAt >= READ_MS && now <= t.expiresAt;
}

export type LiveScreenKind = 'ticket' | 'halt' | null;

/** Qual tela cobre o Bullroom agora. Exposição não aceita ser fechada. */
export function screenFor(s: LiveState | null, closed: boolean, now: number): LiveScreenKind {
  if (!s?.armed) return null;
  if (s.ticket && now <= s.ticket.expiresAt) return 'ticket';
  if (s.exposures.length) return 'halt';
  if (s.halted && !closed) return 'halt';
  return null;
}

export function exposureLine(e: LiveExposure, locale: string): string {
  const name = exchangeName(e.exchange);
  if (e.amount === null) return tr('Não deu para saber quanto executou na {0}. Confira na corretora.', [name]);
  const qty = `${num(e.amount, locale)} ${e.asset}`;
  return e.side === 'long' ? tr('{0} comprados na {1}, sem a venda.', [qty, name]) : tr('{0} vendidos na {1}, sem a compra.', [qty, name]);
}

export interface HaltCopy {
  title: string;
  detail: string;
  release: string;
  closable: boolean;
}

export function haltCopy(s: LiveState): HaltCopy {
  if (s.exposures.length) return { title: tr('Tudo parado: uma perna não saiu'), detail: s.halted ?? '', release: tr('Já resolvi na corretora'), closable: false };
  return { title: tr('Tudo parado'), detail: s.halted ?? '', release: tr('Voltar a operar'), closable: true };
}

export interface ChipView {
  tag: 'REAL' | 'TESTE';
  tone: 'real' | 'test';
  text: string;
}

export function chipView(b: LiveBrief | undefined): ChipView | null {
  if (!b?.armed) return null;
  const mode = b.sandbox ? ({ tag: 'TESTE', tone: 'test' } as const) : ({ tag: 'REAL', tone: 'real' } as const);
  return { ...mode, text: b.halted || b.exposures > 0 ? tr('PARADO') : b.ticketOpen ? tr('ficha') : tr('armado') };
}

/** O selo de dados do topo. Com o modo real armado, "só leitura" seria falso. */
export function dataBadge(simulated: boolean, b: LiveBrief | undefined, stale = false): string {
  if (simulated) return 'SIMULATED';
  if (stale) return 'NOT LIVE';
  return b?.armed ? 'LIVE' : 'LIVE · READ-ONLY';
}

export function dayRows(s: LiveState, locale: string): Array<{ label: string; value: string; tone: Tone }> {
  const { today, limits } = s;
  const plain = (label: string, value: string) => ({ label, value, tone: 'zero' as Tone });
  return [
    { label: tr('Hoje'), value: money(today.pnlUsd, locale), tone: toneOf(today.pnlUsd) },
    plain(tr('Operações'), tr('{0} de {1}', [today.trades, limits.tradesPerDay])),
    plain(tr('Fichas vencidas'), String(today.expired)),
    plain(tr('Fichas recusadas'), String(today.refused)),
    plain(tr('Teto por operação'), `US$ ${num(limits.maxTradeUsd, locale)}`),
    plain(tr('Perda máxima por dia'), `US$ ${num(limits.dailyLossLimitUsd, locale)}`),
  ];
}

/** A passkey fica presa ao nome `localhost`. */
export function originProblem(hostname: string): string | null {
  return hostname === 'localhost' ? null : tr('Para aprovar, abra o Bullroom em http://localhost:5173. A passkey não funciona em {0}.', [hostname]);
}

export interface Outcome {
  title: string;
  tone: Tone;
  rows: Array<{ label: string; value: string; tone?: Tone }>;
  note: string | null;
}

/**
 * O que aconteceu depois do clique em Aprovar. Null quando a tela de parada já conta a história.
 * `body` vem do núcleo; texto de erro é mostrado como veio.
 */
export function outcomeFrom(reply: { ok: true; value: unknown } | { ok: false; details: string[] }, locale: string): Outcome | null {
  if (!reply.ok) return { title: tr('Não executou'), tone: 'zero', rows: [], note: reply.details.join(' ') };
  const body = reply.value as { execution?: { status: string; reasons?: string[]; base?: number; buyAvg?: number; sellAvg?: number; feesUsd?: number; pnlUsd?: number; partial?: boolean; feeEstimated?: boolean }; unwind?: { status: string; filled?: number; average?: number; message?: string } };
  if (body.unwind) {
    if (body.unwind.status === 'done') {
      return {
        title: (body.unwind.filled ?? 0) > 0 ? tr('Ordem de desfazer executada') : tr('A ordem de desfazer não executou'),
        tone: 'zero',
        rows: [{ label: tr('Quantidade'), value: num(body.unwind.filled ?? 0, locale) }, { label: tr('Preço médio'), value: num(body.unwind.average ?? 0, locale) }],
        note: tr('Tudo continua parado até você liberar.'),
      };
    }
    return body.unwind.status === 'rejected' ? { title: tr('A corretora recusou o desfazer'), tone: 'zero', rows: [], note: body.unwind.message ?? null } : null;
  }
  const x = body.execution;
  if (!x) return null;
  if (x.status === 'no_fill') return { title: tr('Nada executou'), tone: 'zero', rows: [], note: (x.reasons ?? []).join(' ') };
  if (x.status !== 'filled') return null;
  const pnl = x.pnlUsd ?? 0;
  return {
    title: x.partial ? tr('Executada em parte, nas duas pernas') : tr('Ordem executada nas duas pernas'),
    tone: toneOf(pnl),
    rows: [
      { label: tr('Quantidade'), value: num(x.base ?? 0, locale) },
      { label: tr('Compra média'), value: num(x.buyAvg ?? 0, locale) },
      { label: tr('Venda média'), value: num(x.sellAvg ?? 0, locale) },
      { label: tr('Taxas'), value: `US$ ${fixed(x.feesUsd ?? 0, 4, locale)}` },
      { label: tr('Resultado, com as taxas'), value: `${sign(pnl)}US$ ${fixed(Math.abs(pnl), 4, locale)}`, tone: toneOf(pnl) },
    ],
    note: x.feeEstimated ? tr('A corretora não informou a taxa em moeda conhecida: esta conta usa a taxa pública. Confira no extrato.') : null,
  };
}
