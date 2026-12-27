import { describe, expect, it } from 'vitest';
import type { PairState, Quote } from '../../../shared/core/types';
import { priceDigits } from '../../../shared/trading/rules';
import { routeOf, routePrices } from './route-model';

const q = (exchange: string, bid: number, ask: number, takerFee = 0.001): Quote => ({ exchange, pair: 'USDC/USDT', bid, ask, takerFee, at: 1, inverted: false });
const pair = (over: Partial<PairState> = {}): PairState => ({
  pair: 'USDC/USDT',
  quotes: [q('kraken', 1.0006, 1.0008, 0.0026), q('binance', 1.00069, 1.0007), q('bybit', 1.0006, 1.0007)],
  best: { pair: 'USDC/USDT', buyOn: 'bybit', sellOn: 'binance', grossPct: -0.001, netPct: -0.201 },
  ...over,
});

describe('a conta do spread', () => {
  it('as parcelas somam o líquido da placa', () => {
    const r = routeOf(pair())!;
    expect(r.gross + r.buyFee + r.sellFee).toBeCloseTo(r.net, 6);
    expect([r.buyAt, r.sellAt]).toEqual([1.0007, 1.00069]);
    expect(r.withdraw).toBeNull();
  });
  it('com o saque estimado, ele entra na soma', () => {
    const best = { ...pair().best!, transfer: { asset: 'USDC', from: 'bybit', fee: 1, sizeUsd: 1000, costPct: 0.1, netPct: -0.301 } };
    const r = routeOf(pair({ best }))!;
    expect(r.gross + r.buyFee + r.sellFee + r.withdraw!).toBeCloseTo(r.net, 6);
  });
  it('taxa de saque não informada: avisa e fica fora da conta', () => {
    const best = { ...pair().best!, transfer: { asset: 'USDC', from: 'bybit', fee: null, sizeUsd: 1000, costPct: null, netPct: null, missing: 'fee' as const } };
    expect(routeOf(pair({ best }))).toMatchObject({ withdraw: null, withdrawMissing: true, net: -0.201 });
  });
  it('sem rota, ou sem a cotação de uma ponta, não inventa', () => {
    expect(routeOf(undefined)).toBeNull();
    expect(routeOf(pair({ best: null }))).toBeNull();
    expect(routeOf(pair({ quotes: [q('bybit', 1, 1.1)] }))).toBeNull();
  });
  it('as pontas da rota vêm primeiro', () => {
    expect(routePrices(pair()).map((p) => [p.exchange, p.side])).toEqual([['bybit', 'buy'], ['binance', 'sell'], ['kraken', null]]);
  });
  it('casas decimais pelo tamanho do preço', () => {
    expect([64123.5, 145.2, 1.0007, 0.00001234].map(priceDigits)).toEqual([2, 3, 5, 9]);
  });
});
