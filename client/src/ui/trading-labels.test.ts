import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import type { BotTrading } from '../../../shared/trading/types';
import { isBullroomRoom, roomMembersTitle, tradingActivityFallback, tradingHeading, tradingRoleLabel, tradingStatusLabel, tradingValue } from './trading-labels';

const T: BotTrading = { exchange: 'Binance', pair: 'BTC/USDT', strategy: 'Grid', position: 'long', pnlUsd: 0, dailyLossLimitUsd: 5 };
const bot = (over: Partial<BotTrading> = {}) => ({ trading: { ...T, ...over } }) as AgentInfo;
const observer = { badge: { value: 0.3, unit: 'bp' } } as AgentInfo;
const common = { kind: 'main', status: 'working' } as AgentInfo;

describe('rótulos dos robôs do motor de paper', () => {
  const sim = (over: Partial<BotTrading> = {}): Pick<AgentInfo, 'trading'> => ({ trading: { exchange: 'A + B', pair: 'BTC/USDT', strategy: 'Arbitragem', position: 'flat', pnlUsd: 0, dailyLossLimitUsd: 5, simulated: true, ...over } });

  it('nunca aparece como "zerado": ou espera, ou parou, ou foi ejetado', () => {
    expect(tradingRoleLabel(sim())).toBe('esperando');
    expect(tradingRoleLabel(sim({ parked: true }))).toBe('parado');
    expect(tradingRoleLabel(sim({ ejectedAt: 1 }))).toBe('ejetado');
    expect(tradingStatusLabel(sim())).toBe('Esperando oportunidade');
    expect(tradingStatusLabel(sim({ parked: true }))).toBe('Parado: sem saldo');
    expect(tradingStatusLabel(sim({ ejectedAt: 1 }))).toBe('Ejetado');
  });
});

describe('rótulos dos modos de trading', () => {
  it('robô: posição na linha, estado no painel', () => {
    expect(tradingRoleLabel(bot())).toBe('comprado');
    expect(tradingRoleLabel(bot({ position: 'short' }))).toBe('vendido');
    expect(tradingRoleLabel(bot({ position: 'flat' }))).toBe('zerado');
    expect(tradingStatusLabel(bot())).toBe('Operando');
    expect(tradingStatusLabel(bot({ position: 'flat' }))).toBe('Zerado');
    expect(tradingHeading(bot())).toBe('Robô');
    expect(tradingActivityFallback(bot({ position: 'flat' }))).toBe('sem operação ainda');
  });

  it('robô ejetado: "ejetado", nunca "offline"', () => {
    expect(tradingRoleLabel(bot({ ejectedAt: 1 }))).toBe('ejetado');
    expect(tradingStatusLabel(bot({ ejectedAt: 1, position: 'long' }))).toBe('Ejetado');
  });

  it('corretora observada (ao vivo)', () => {
    expect(tradingRoleLabel(observer)).toBe('corretora');
    expect(tradingStatusLabel(observer)).toBe('Ao vivo');
    expect(tradingHeading(observer)).toBe('Corretora');
    expect(tradingActivityFallback(observer)).toBe('ao vivo');
  });

  it('agente comum: null (fica o rótulo do habblaud)', () => {
    expect(tradingRoleLabel(common)).toBeNull();
    expect(tradingStatusLabel(common)).toBeNull();
    expect(tradingHeading(common)).toBeNull();
    expect(tradingActivityFallback(common)).toBeNull();
  });
});

describe('cartão da sala no Bullroom', () => {
  it('sala do Bullroom não tem pasta: par, carteiras, máquinas, simulação e simulador', () => {
    for (const path of ['openspread://BTC/USDT', 'openspread://wallets/solana', 'openspread://machines', 'sim://ETH/USDT']) expect(isBullroomRoom({ path }), path).toBe(true);
    expect(isBullroomRoom({ path: 'C:/proj', simulation: true })).toBe(true);
    expect(isBullroomRoom({ path: 'C:/proj' })).toBe(false);
  });
  it('título da lista: robôs, corretoras, carteiras, misto ou agentes comuns', () => {
    const wallet = { wallet: { chain: 'solana' } } as AgentInfo;
    expect(roomMembersTitle([bot(), bot()])).toBe('Robôs');
    expect(roomMembersTitle([observer, observer])).toBe('Corretoras');
    expect(roomMembersTitle([wallet])).toBe('Carteiras');
    expect(roomMembersTitle([bot(), observer])).toBe('Na sala');
    expect(roomMembersTitle([common, bot()])).toBeNull();
    expect(roomMembersTitle([])).toBeNull();
  });
});

describe('número e atividade na lista', () => {
  const bot = (over: object) => ({ trading: { position: 'long', pnlUsd: -0.05, ...over } }) as unknown as Parameters<typeof tradingValue>[0];
  it('mostra perda com o tom de perda, e nada para agente comum', () => {
    expect(tradingValue(bot({}))).toMatchObject({ tone: 'loss' });
    expect(tradingValue({ badge: { value: 0.6, unit: 'bp' } })?.text).toContain('bp');
    expect(tradingValue({})).toBeNull();
  });
  it('robô posicionado não diz que está sem operação', () => {
    expect(tradingActivityFallback(bot({}))).toBe('posição aberta');
    expect(tradingActivityFallback(bot({ position: 'flat' }))).toBe('sem operação ainda');
  });
});
