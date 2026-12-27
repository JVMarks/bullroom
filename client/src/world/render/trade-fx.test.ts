import { describe, expect, it } from 'vitest';
import type { BotTrading } from '../../../../shared/trading/types';
import { closedTrade } from './trade-fx';

const t = (position: BotTrading['position'], pnlUsd: number, trades: number) => ({ position, pnlUsd, stats: { trades } }) as BotTrading;

describe('operação fechada', () => {
  it('mede do momento em que abriu até fechar, não o PL do dia', () => {
    let s = closedTrade(undefined, t('flat', 5, 3)).seen;
    s = closedTrade(s, t('long', 5.1, 3)).seen;
    s = closedTrade(s, t('long', 4.7, 3)).seen;
    const r = closedTrade(s, t('flat', 4.75, 4));
    expect(r.delta).toBe(-0.25);
    expect(closedTrade(r.seen, t('flat', 4.75, 4)).delta).toBeNull();
  });
  it('não inventa resultado na primeira vez nem quando a contagem volta', () => {
    expect(closedTrade(undefined, t('flat', 9, 7)).delta).toBeNull();
    expect(closedTrade({ trades: 7, basePnl: 9 }, t('flat', 1, 2)).delta).toBeNull();
  });
  it('resultado que arredonda para zero não aparece', () => {
    expect(closedTrade({ trades: 1, basePnl: 1 }, t('flat', 1.004, 2)).delta).toBeNull();
  });
});
