import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../../shared/types';
import { deskLight, LEVEL, spreadEdges } from './floor-light';

const bot = (position: string, pnlUsd: number, extra: object = {}) => ({ status: 'working', trading: { position, pnlUsd, ...extra } }) as unknown as AgentInfo;

describe('luz de pregão', () => {
  it('posição aberta acende forte, e ganho e perda têm a mesma força', () => {
    const gain = deskLight(bot('long', 2), false)!;
    const loss = deskLight(bot('short', -2), false)!;
    expect(gain).toEqual({ level: LEVEL.open, tone: 'gain' });
    expect(loss).toEqual({ level: LEVEL.open, tone: 'loss' });
  });
  it('zerado fica fraco e sem tom, mesmo com resultado no dia', () => {
    expect(deskLight(bot('flat', 9), false)).toEqual({ level: LEVEL.watching, tone: null });
  });
  it('ejetado ou sem conexão apaga', () => {
    expect(deskLight(bot('long', -9, { ejectedAt: 1 }), false)!.level).toBe(LEVEL.off);
    expect(deskLight({ ...bot('long', 1), status: 'offline' }, false)!.level).toBe(LEVEL.off);
  });
  it('corretora: só as pontas do spread acendem forte, e nunca com cor de resultado', () => {
    const ex = { status: 'working', badge: { value: 3, unit: 'bp' } } as unknown as AgentInfo;
    expect(deskLight(ex, true)).toEqual({ level: LEVEL.open, tone: null });
    expect(deskLight(ex, false)).toEqual({ level: LEVEL.watching, tone: null });
  });
  it('personagem comum não tem luz própria', () => {
    expect(deskLight({ status: 'working' } as AgentInfo, false)).toBeNull();
  });
  it('empate na ponta acende todas as empatadas', () => {
    expect([...spreadEdges([{ id: 'a', value: 0.3 }, { id: 'b', value: -0.7 }, { id: 'c', value: 0.3 }, { id: 'd', value: 0 }])].sort()).toEqual(['a', 'b', 'c']);
  });
  it('acha a mais barata e a mais cara; preços iguais ou uma só não têm ponta', () => {
    expect([...spreadEdges([{ id: 'a', value: 1 }, { id: 'b', value: -2 }, { id: 'c', value: 0 }])].sort()).toEqual(['a', 'b']);
    expect(spreadEdges([{ id: 'a', value: 1 }, { id: 'b', value: 1 }]).size).toBe(0);
    expect(spreadEdges([{ id: 'a', value: 1 }]).size).toBe(0);
  });
});
