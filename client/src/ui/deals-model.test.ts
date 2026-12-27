import { describe, expect, it } from 'vitest';
import { TradingSimulator } from '../../../shared/trading/simulator';
import { dealChart, feedMatches, rankBots, rankEnds, winRate } from './deals-model';

const T0 = 1_760_000_000_000;
const MIN = 60_000;
const stats = (series: Array<[number, number]>, deals = [] as Array<{ openedAt: number; at: number; pnlUsd: number }>) => ({
  trades: deals.length, wins: 0, peakPnlUsd: 0, maxDrawdownUsd: 0, btcStartUsd: 0, btcNowUsd: 0, deals,
  series: series.map(([m, pnlUsd]) => ({ at: T0 + m * MIN, pnlUsd })),
});

describe('dealChart', () => {
  it('sem dois pontos não desenha', () => {
    expect(dealChart(undefined, MIN, T0, 300, 80)).toBeNull();
    expect(dealChart(stats([[0, 0]]), MIN, T0, 300, 80)).toBeNull();
  });

  it('a escala sempre inclui o zero, mesmo só com perda', () => {
    const c = dealChart(stats([[0, -2], [1, -3]]), 60 * MIN, T0 + MIN, 300, 80)!;
    expect(c.max).toBe(0);
    expect(c.min).toBe(-3);
    expect(c.zeroY).toBeLessThan(c.points[0].y);
    expect(c.whole).toBe(true);
  });

  it('na janela curta, começa na borda com o valor que valia ali', () => {
    const c = dealChart(stats([[0, 1], [10, 5], [20, 6]]), 5 * MIN, T0 + 20 * MIN, 300, 80)!;
    expect(c.whole).toBe(false);
    expect(c.points[0]).toMatchObject({ at: T0 + 15 * MIN, pnlUsd: 5 });
  });

  it('marca cada operação da janela em cima da linha', () => {
    const d = (m: number, pnlUsd: number) => ({ openedAt: T0 + (m - 1) * MIN, at: T0 + m * MIN, pnlUsd });
    const c = dealChart(stats([[0, 0], [10, 5], [20, 3]], [d(10, 5), d(20, -2)]), 60 * MIN, T0 + 20 * MIN, 300, 80)!;
    expect(c.marks.map((m) => m.deal.pnlUsd)).toEqual([5, -2]);
    expect(c.marks[0].y).toBe(c.points[1].y);
    expect(dealChart(stats([[0, 0], [10, 5], [20, 3]], [d(10, 5), d(20, -2)]), 5 * MIN, T0 + 20 * MIN, 300, 80)!.marks).toHaveLength(1);
  });
});

describe('acerto e filtros', () => {
  const few = (w: number, t: number) => `${w} de ${t}`;
  it('até 30 operações mostra a amostra, não o percentual', () => {
    expect(winRate(0, 0, few)).toBeNull();
    expect(winRate(3, 5, few)).toBe('3 de 5');
    expect(winRate(15, 30, few)).toBe('50%');
  });
  it('filtro do feed', () => {
    expect(feedMatches({}, 'all')).toBe(true);
    expect(feedMatches({}, 'closed')).toBe(false);
    expect(feedMatches({ resultUsd: 0 }, 'closed')).toBe(true);
    expect(feedMatches({ resultUsd: 0 }, 'gain')).toBe(false);
    expect(feedMatches({ resultUsd: -1 }, 'loss')).toBe(true);
  });
});

describe('operações do simulador', () => {
  const sim = new TradingSimulator({ seed: 7, bots: 54 }, T0);
  const closed = new Map<string, number>();
  let now = T0;
  for (let i = 0; i < 60; i++) {
    now += 20_000;
    for (const f of sim.tick(now).feed) if (f.activity.resultUsd !== undefined) closed.set(f.agentId, (closed.get(f.agentId) ?? 0) + 1);
  }
  const snap = sim.snapshot(now);

  it('PL = soma das fechadas + o que está aberto; cada fechada saiu no feed com o resultado', () => {
    for (const a of snap.agents) {
      const t = a.trading!;
      const s = t.stats!;
      const sum = (s.deals ?? []).reduce((n, d) => n + d.pnlUsd, 0);
      expect(s.deals?.length ?? 0).toBe(s.trades);
      expect(closed.get(a.id) ?? 0).toBe(s.trades);
      expect(sum + (s.open ? t.pnlUsd - s.open.pnlUsd : 0)).toBeCloseTo(t.pnlUsd, 2);
      expect(!!s.open).toBe(t.position !== 'flat' && t.ejectedAt === undefined);
      for (const d of s.deals ?? []) expect(d.at).toBeGreaterThan(d.openedAt);
    }
  });

  it('o ejetado que saiu da sala continua no placar, e o placar fecha com a carteira', () => {
    const s2 = new TradingSimulator({ seed: 3, bots: 12 }, T0);
    const id = s2.snapshot(T0).agents[0].id;
    s2.setPnl(id, -5);
    s2.tick(T0 + 20_000);
    s2.tick(T0 + 60_000);
    const sn = s2.snapshot(T0 + 60_000);
    expect(sn.agents.some((a) => a.id === id)).toBe(false);
    const ranked = rankBots(sn);
    expect(ranked).toHaveLength(12);
    expect(ranked[11]).toMatchObject({ id, gone: true, ejected: true });
    expect(ranked.reduce((n, r) => n + r.pnlUsd, 0)).toBeCloseTo(sn.portfolio!.totalPnlUsd, 2);
  });

  it('pontas do placar sem repetir ninguém', () => {
    expect(rankEnds([1, 2, 3], 2)).toEqual({ top: [1, 2, 3], bottom: [], hidden: 0 });
    expect(rankEnds([1, 2, 3, 4, 5, 6], 2)).toEqual({ top: [1, 2], bottom: [5, 6], hidden: 2 });
  });
});
