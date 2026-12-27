// Bullroom: resultado de cada operação fechada, subindo ao lado do balão de PL. Ganho e perda têm o mesmo tamanho, tempo e
// movimento: a sala mostra o que aconteceu, não comemora. Puro (testável); o desenho fica no overlay.
import type { BotTrading } from '../../../../shared/trading/types';

/** O que se guarda de cada robô entre quadros. */
export interface TradeSeen {
  trades: number;
  /** PL na última vez em que o robô estava zerado (o valor de antes da operação aberta). */
  basePnl: number;
}

/**
 * Compara com o que se viu antes. `delta` é o resultado da operação que acabou de fechar, ou null se nenhuma fechou.
 * Primeira vez, ou contagem que voltou (reinício, replay): só guarda, sem inventar resultado.
 */
export function closedTrade(prev: TradeSeen | undefined, t: Pick<BotTrading, 'position' | 'pnlUsd' | 'stats'>): { seen: TradeSeen; delta: number | null } {
  const trades = t.stats?.trades ?? 0;
  if (!prev || trades < prev.trades) return { seen: { trades, basePnl: t.pnlUsd }, delta: null };
  if (trades > prev.trades) {
    const cents = Math.round((t.pnlUsd - prev.basePnl) * 100);
    return { seen: { trades, basePnl: t.pnlUsd }, delta: cents === 0 ? null : cents / 100 };
  }
  return { seen: t.position === 'flat' ? { trades, basePnl: t.pnlUsd } : prev, delta: null };
}
