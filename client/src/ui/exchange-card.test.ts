import { describe, expect, it } from 'vitest';
import type { CoreState } from '../../../shared/core/types';
import { exchangeModel } from './exchange-card';

const quote = (exchange: string, pair: string, bid: number, ask: number) => ({ exchange, pair, bid, ask, takerFee: 0.001, at: 5, inverted: false });
const state = {
  rev: 1, at: 10, exchanges: [],
  pairs: [
    { pair: 'BTC/USDT', quotes: [quote('okx', 'BTC/USDT', 99, 101), quote('kraken', 'BTC/USDT', 100, 102)], best: { pair: 'BTC/USDT', buyOn: 'okx', sellOn: 'kraken', grossPct: -1, netPct: -1.2 } },
    { pair: 'ETH/USDT', quotes: [quote('okx', 'ETH/USDT', 9, 10)], best: null },
  ],
} as unknown as CoreState;

describe('cartão da corretora', () => {
  it('traz os preços, o papel na rota e as outras salas', () => {
    expect(exchangeModel('core:okx:BTC/USDT', state)).toMatchObject({ bid: 99, ask: 101, ownBp: 200, feePct: 0.1, role: 'buy', others: ['ETH/USDT'] });
    expect(exchangeModel('core:kraken:BTC/USDT', state)).toMatchObject({ role: 'sell', others: [] });
  });
  it('quem não é corretora, ou saiu da leitura, não tem cartão', () => {
    for (const id of ['core:bot:x', 'core:wallet:solana:abc', 'core:bybit:BTC/USDT', 'sim:bot-1']) expect(exchangeModel(id, state)).toBeNull();
    expect(exchangeModel('core:okx:BTC/USDT', null)).toBeNull();
  });
});
