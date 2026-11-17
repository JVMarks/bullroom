import { describe, expect, it } from 'vitest';
import type { CheckResult } from '../../../shared/core/types';
import { draftProblems, engineFor, feeRows, formatFee, isVolatile, normalizePair, parseAlertPct, parseAmount, roomSummary, sameConfig, searchExchanges, transferLine } from './markets-model';

const LIMITS = { minExchanges: 2, maxExchanges: 20, maxPairs: 20, minPollMs: 5000, maxPollMs: 300000, maxAlerts: 20, minAlertPct: -1, maxAlertPct: 10, minSizeUsd: 10, maxSizeUsd: 10000000 };

const CHECK: CheckResult = {
  at: 1,
  exchanges: [
    { id: 'binance', ok: true, listings: [{ pair: 'USDC/USDT', symbol: 'USDC/USDT', inverted: false, active: true, takerFee: 0.001 }, { pair: 'DAI/USDT', symbol: 'DAI/USDT', inverted: false, active: false, takerFee: 0.001 }] },
    { id: 'coinbaseexchange', ok: true, listings: [{ pair: 'USDC/USDT', symbol: 'USDT/USDC', inverted: true, active: true, takerFee: 0.006 }, { pair: 'DAI/USDT', symbol: null, inverted: false, active: false, takerFee: null }] },
    { id: 'kraken', ok: false, error: 'timeout', listings: [{ pair: 'USDC/USDT', symbol: null, inverted: false, active: false, takerFee: null }, { pair: 'DAI/USDT', symbol: null, inverted: false, active: false, takerFee: null }] },
  ],
};

describe('motor de paper no config do painel Mercados', () => {
  const engine = { enabled: true, policy: { maxTradeUsd: 100, minNetPct: 0.05, maxQuoteAgeMs: 20000, dailyLossLimitUsd: 5, allowedPairs: ['BTC/USDT', 'ERA/USDT'] }, totalUsd: 1000, reservePct: 20, capPct: 50, minUsd: 50, latencyMs: 1000, cooldownMs: 30000 };
  const base = { exchanges: ['a', 'b'], pairs: ['BTC/USDT'], pollMs: 10000, alerts: [], transfer: { sizeUsd: 1000, withdrawFees: {} } };

  it('mudar o motor conta como mudança', () => {
    expect(sameConfig({ ...base, engine }, { ...base, engine })).toBe(true);
    expect(sameConfig({ ...base, engine }, { ...base })).toBe(false);
    expect(sameConfig({ ...base, engine }, { ...base, engine: { ...engine, totalUsd: 2000 } })).toBe(false);
  });

  it('par que saiu da lista sai dos permitidos, sem mexer no original', () => {
    const next = engineFor(engine, ['BTC/USDT']);
    expect(next?.policy.allowedPairs).toEqual(['BTC/USDT']);
    expect(next?.totalUsd).toBe(1000);
    expect(engine.policy.allowedPairs).toEqual(['BTC/USDT', 'ERA/USDT']);
  });

  it('sem motor continua sem motor', () => {
    expect(engineFor(undefined, ['BTC/USDT'])).toBeUndefined();
  });

  it('ligar o Nostr ou trocar um relay conta como mudança', () => {
    const nostr = { enabled: true, relays: ['wss://relay.damus.io'] };
    expect(sameConfig({ ...base, nostr }, { ...base, nostr: { ...nostr, relays: [...nostr.relays] } })).toBe(true);
    expect(sameConfig({ ...base, nostr }, base)).toBe(false);
    expect(sameConfig({ ...base, nostr }, { ...base, nostr: { ...nostr, enabled: false } })).toBe(false);
    expect(sameConfig({ ...base, nostr }, { ...base, nostr: { ...nostr, relays: ['wss://nos.lol'] } })).toBe(false);
  });
});

describe('painel Mercados: regras', () => {
  it('normaliza o par digitado e recusa o que não é par', () => {
    expect(normalizePair(' btc/usdt ')).toBe('BTC/USDT');
    expect(normalizePair('eth-usdt')).toBe('ETH/USDT');
    expect(normalizePair('sol usdc')).toBe('SOL/USDC');
    expect(normalizePair('BTCUSDT')).toBeNull();
    expect(normalizePair('USDT/USDT')).toBeNull();
    expect(normalizePair('B/USDT')).toBeNull();
  });

  it('volátil = alguma das moedas não é estável nem fiduciária', () => {
    expect(isVolatile('USDC/USDT')).toBe(false);
    expect(isVolatile('USDT/BRL')).toBe(false);
    expect(isVolatile('BTC/USDT')).toBe(true);
    expect(isVolatile('ETH/BTC')).toBe(true);
  });

  it('resume a sala pela conferência: quem lista (com taxa e invertido), quem está inativo, se abre', () => {
    const usdc = roomSummary('USDC/USDT', ['binance', 'coinbaseexchange', 'kraken'], CHECK);
    expect(usdc.checked).toBe(true);
    expect(usdc.listed).toEqual([
      { id: 'binance', name: 'Binance', takerFee: 0.001, inverted: false },
      { id: 'coinbaseexchange', name: 'Coinbase', takerFee: 0.006, inverted: true },
    ]);
    expect(usdc.opens).toBe(true);
    const dai = roomSummary('DAI/USDT', ['binance', 'coinbaseexchange'], CHECK);
    expect(dai.listed).toEqual([]);
    expect(dai.inactive.map((e) => e.id)).toEqual(['binance']);
    expect(dai.opens).toBe(false);
  });

  it('sem conferência, ou com corretora/par fora dela, a sala fica "não conferida"', () => {
    expect(roomSummary('USDC/USDT', ['binance', 'okx'], null).checked).toBe(false);
    expect(roomSummary('USDC/USDT', ['binance', 'okx'], CHECK).checked).toBe(false);
    expect(roomSummary('ETH/USDT', ['binance'], CHECK).checked).toBe(false);
  });

  it('busca casa id ou nome, prefixo primeiro, sem as já escolhidas e com limite', () => {
    const known = ['binance', 'binanceus', 'bitget', 'coinbaseexchange', 'kucoin', 'okx'];
    expect(searchExchanges(known, 'coin', [])).toEqual(['coinbaseexchange', 'kucoin']);
    expect(searchExchanges(known, 'BIN', ['binance'])).toEqual(['binanceus']);
    expect(searchExchanges(known, '', [], 2)).toEqual(['binance', 'binanceus']);
    expect(searchExchanges(known, 'zzz', [])).toEqual([]);
  });

  it('taxa como porcentagem com 2 casas na língua da interface', () => {
    expect(formatFee(0.001, 'en-US')).toBe('0.10%');
    expect(formatFee(0.006, 'pt-BR')).toBe('0,60%');
  });

  it('problemas do rascunho seguem os limites do núcleo', () => {
    expect(draftProblems({ exchanges: ['binance'], pairs: [], pollMs: 10000, alerts: [], transfer: { sizeUsd: 1000, withdrawFees: {} } }, LIMITS)).toHaveLength(2);
    expect(draftProblems({ exchanges: ['binance', 'okx'], pairs: ['BTC/USDT'], pollMs: 10000, alerts: [], transfer: { sizeUsd: 1000, withdrawFees: {} } }, LIMITS)).toEqual([]);
  });

  it('compara configurações pela ordem e pelo intervalo', () => {
    const a = { exchanges: ['binance', 'okx'], pairs: ['BTC/USDT'], pollMs: 10000, alerts: [], transfer: { sizeUsd: 1000, withdrawFees: {} } };
    expect(sameConfig(a, { ...a, exchanges: ['binance', 'okx'] })).toBe(true);
    expect(sameConfig(a, { ...a, exchanges: ['okx', 'binance'] })).toBe(false);
    expect(sameConfig(a, { ...a, pollMs: 20000 })).toBe(false);
  });

  it('nível do alerta aceita vírgula, ponto e %; recusa texto e fora da faixa', () => {
    expect(parseAlertPct('0,05')).toBe(0.05);
    expect(parseAlertPct(' 0.1% ')).toBe(0.1);
    expect(parseAlertPct('-0,2')).toBe(-0.2);
    expect(parseAlertPct('abc')).toBeNull();
    expect(parseAlertPct('11')).toBeNull();
    expect(parseAlertPct('')).toBeNull();
  });

  it('mudar ou tirar um alerta conta como mudança', () => {
    const a = { exchanges: ['binance', 'okx'], pairs: ['BTC/USDT'], pollMs: 10000, alerts: [{ pair: 'BTC/USDT', abovePct: 0.05 }], transfer: { sizeUsd: 1000, withdrawFees: {} } };
    expect(sameConfig(a, { ...a, alerts: [{ pair: 'BTC/USDT', abovePct: 0.05 }] })).toBe(true);
    expect(sameConfig(a, { ...a, alerts: [{ pair: 'BTC/USDT', abovePct: 0.1 }] })).toBe(false);
    expect(sameConfig(a, { ...a, alerts: [] })).toBe(false);
  });

  it('taxas de saque pedidas: só corretora × moeda-base que a conferência diz que a corretora lista', () => {
    expect(feeRows(['binance', 'coinbaseexchange', 'kraken'], ['USDC/USDT', 'DAI/USDT'], CHECK)).toEqual([
      { exchange: 'binance', asset: 'USDC' },
      { exchange: 'binance', asset: 'DAI' },
      { exchange: 'coinbaseexchange', asset: 'USDC' },
    ]);
    expect(feeRows(['binance'], ['USDC/USDT'], null)).toEqual([]);
  });

  it('quantidade digitada aceita vírgula ou ponto e recusa negativo e texto', () => {
    expect(parseAmount('1')).toBe(1);
    expect(parseAmount(' 0,5 ')).toBe(0.5);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('2000000')).toBeNull();
  });

  it('linha do saque no cartão: incluído, não informado ou não estimado', () => {
    const best = { pair: 'USDC/USDT', buyOn: 'bybit', sellOn: 'binance', grossPct: 0, netPct: -0.2 };
    expect(transferLine(best, 'pt-BR')).toBeNull();
    const ok = transferLine({ ...best, transfer: { asset: 'USDC', from: 'bybit', sizeUsd: 1000, fee: 1, costPct: 0.1, netPct: -0.3 } }, 'pt-BR')!;
    expect(ok.tone).toBe('ok');
    expect(ok.text).toBe('Com o saque de 1,00 USDC na Bybit: -0,30% (operação de US$ 1.000)');
    const miss = transferLine({ ...best, transfer: { asset: 'USDC', from: 'bybit', sizeUsd: 1000, fee: null, costPct: null, netPct: null, missing: 'fee' } }, 'pt-BR')!;
    expect(miss).toMatchObject({ tone: 'warn' });
    expect(miss.text).toContain('Bybit · USDC');
  });

  it('mudar o tamanho ou uma taxa de saque conta como mudança', () => {
    const a = { exchanges: ['binance', 'okx'], pairs: ['USDC/USDT'], pollMs: 10000, alerts: [], transfer: { sizeUsd: 1000, withdrawFees: { okx: { USDC: 1 } } } };
    expect(sameConfig(a, { ...a, transfer: { sizeUsd: 1000, withdrawFees: { okx: { USDC: 1 } } } })).toBe(true);
    expect(sameConfig(a, { ...a, transfer: { sizeUsd: 500, withdrawFees: { okx: { USDC: 1 } } } })).toBe(false);
    expect(sameConfig(a, { ...a, transfer: { sizeUsd: 1000, withdrawFees: {} } })).toBe(false);
  });
});
