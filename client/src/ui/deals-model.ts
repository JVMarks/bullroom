// Bullroom: operações com começo, meio e fim (gráfico e lista do cartão do robô), filtros do feed e placar do simulador.
// Puro (testável): sem DOM.
import type { Activity, OfficeSnapshot } from '../../../shared/types';
import type { BotDeal, BotStats } from '../../../shared/trading/types';

/** Abaixo disto o acerto sai como contagem ("3 de 5"): percentual com pouca amostra engana. */
export const MIN_SAMPLE = 30;

export interface DealMark {
  x: number;
  y: number;
  deal: BotDeal;
}

export interface DealChart {
  /** Linha do PL no tempo. */
  path: string;
  zeroY: number;
  marks: DealMark[];
  points: Array<{ x: number; y: number; at: number; pnlUsd: number }>;
  min: number;
  max: number;
  /** Primeiro instante desenhado. */
  from: number;
  /** O robô é mais novo que a janela pedida: o gráfico mostra a vida toda dele. */
  whole: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Gráfico do PL na janela. A escala sempre inclui o zero. null = ainda sem dois pontos. */
export function dealChart(s: BotStats | undefined, windowMs: number, now: number, w: number, h: number, pad = 7): DealChart | null {
  const series = s?.series ?? [];
  const cut = now - windowMs;
  const firstIn = series.findIndex((p) => p.at >= cut);
  if (firstIn < 0) return null;
  // um ponto antes da janela, para a linha começar na borda com o valor que valia ali
  const inside = series.slice(firstIn);
  const whole = firstIn === 0;
  const shown = whole ? inside : [{ at: cut, pnlUsd: series[firstIn - 1].pnlUsd }, ...inside];
  if (shown.length < 2) return null;
  const from = shown[0].at;
  const to = Math.max(now, shown[shown.length - 1].at);
  const values = shown.map((p) => p.pnlUsd);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const X = (at: number) => r1(pad + ((at - from) / (to - from || 1)) * (w - pad * 2));
  const Y = (v: number) => r1(h - pad - ((v - min) / span) * (h - pad * 2));
  const points = shown.map((p) => ({ x: X(p.at), y: Y(p.pnlUsd), at: p.at, pnlUsd: p.pnlUsd }));
  points.push({ ...points[points.length - 1], x: X(to), at: to });
  const nearest = (at: number) => points.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
  const marks = (s?.deals ?? []).filter((d) => d.at >= from).map((deal) => ({ x: X(deal.at), y: nearest(deal.at).y, deal }));
  return { path: points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(''), zeroY: Y(0), marks, points, min, max, from, whole };
}

/** "75%" com amostra; "3 de 5" (por `few`) até 30 operações; null sem nenhuma. */
export function winRate(wins: number, trades: number, few: (wins: number, trades: number) => string): string | null {
  if (!trades) return null;
  return trades < MIN_SAMPLE ? few(wins, trades) : `${Math.round((wins / trades) * 100)}%`;
}

export type FeedFilter = 'all' | 'closed' | 'gain' | 'loss';

export function feedMatches(a: Pick<Activity, 'resultUsd'>, f: FeedFilter): boolean {
  if (f === 'all') return true;
  if (a.resultUsd === undefined) return false;
  return f === 'closed' || (f === 'gain' ? a.resultUsd > 0 : a.resultUsd < 0);
}

export interface RankedBot {
  id: string;
  name: string;
  pair: string;
  pnlUsd: number;
  trades: number;
  wins: number;
  /** Já saiu da sala (ejetado): sem cartão para abrir. */
  gone: boolean;
  ejected: boolean;
}

/** Todos os robôs do dia, do melhor ao pior PL, com os ejetados que já saíram. */
export function rankBots(snap: Pick<OfficeSnapshot, 'agents' | 'portfolio'> | null | undefined): RankedBot[] {
  const out: RankedBot[] = [];
  for (const a of snap?.agents ?? []) {
    const t = a.trading;
    if (t) out.push({ id: a.id, name: a.name, pair: t.pair, pnlUsd: t.pnlUsd, trades: t.stats?.trades ?? 0, wins: t.stats?.wins ?? 0, gone: false, ejected: t.ejectedAt !== undefined });
  }
  for (const g of snap?.portfolio?.gone ?? []) out.push({ ...g, gone: true, ejected: true });
  return out.sort((a, b) => b.pnlUsd - a.pnlUsd || a.id.localeCompare(b.id));
}

/** Pontas do placar: os `n` melhores e os `n` piores, sem repetir ninguém; `hidden` = quantos ficaram no meio. */
export function rankEnds<T>(ranked: readonly T[], n: number): { top: T[]; bottom: T[]; hidden: number } {
  if (ranked.length <= n * 2) return { top: ranked.slice(), bottom: [], hidden: 0 };
  return { top: ranked.slice(0, n), bottom: ranked.slice(-n), hidden: ranked.length - n * 2 };
}
