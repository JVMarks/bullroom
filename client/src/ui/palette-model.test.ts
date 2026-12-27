import { describe, expect, it } from 'vitest';
import { extremes, fold, scoreItem, searchItems, type PaletteItem } from './palette-model';

const item = (id: string, label: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({ id, group: 'g', label, run: () => {}, ...extra });

describe('paleta de comandos', () => {
  it('ignora acento e maiúscula', () => {
    expect(fold('Análises É')).toBe('analises e');
    expect(scoreItem({ label: 'Análises' }, 'ANALI')).toBeGreaterThan(0);
  });
  it('exige todas as palavras digitadas', () => {
    expect(scoreItem({ label: 'Mercados', hint: 'corretoras e pares' }, 'mercados pares')).toBeGreaterThan(0);
    expect(scoreItem({ label: 'Mercados', hint: 'corretoras e pares' }, 'mercados nostr')).toBe(0);
  });
  it('começo do nome vence palavra do meio, que vence a descrição', () => {
    const list = [item('dica', 'Agenda', { hint: 'robôs' }), item('meio', 'Ver robôs'), item('comeco', 'Robôs')];
    expect(searchItems(list, 'robo').map((i) => i.id)).toEqual(['comeco', 'meio', 'dica']);
  });
  it('acha o par pela segunda moeda', () => {
    expect(searchItems([item('a', 'USDT/USDC'), item('b', 'BTC/USDT')], 'usdc').map((i) => i.id)).toEqual(['a']);
  });
  it('sem busca, esconde os itens que só aparecem na busca', () => {
    const list = [item('painel', 'Mercados'), item('robo', 'Rafael', { searchOnly: true })];
    expect(searchItems(list, '  ').map((i) => i.id)).toEqual(['painel']);
    expect(searchItems(list, 'raf').map((i) => i.id)).toEqual(['robo']);
  });
});

describe('melhor e pior agora', () => {
  const bot = (pnlUsd: number, ejectedAt?: number) => ({ trading: { pnlUsd, ejectedAt } }) as Parameters<typeof extremes>[0][number];
  it('ignora ejetados', () => {
    const r = extremes([bot(1), bot(-2), bot(-9, 1)]);
    expect(r?.best.trading?.pnlUsd).toBe(1);
    expect(r?.worst.trading?.pnlUsd).toBe(-2);
  });
  it('sem diferença entre eles, não aponta ninguém', () => {
    expect(extremes([bot(0), bot(0)])).toBeNull();
    expect(extremes([bot(3)])).toBeNull();
  });
  it('não compara unidades diferentes', () => {
    const b = (value: number, unit: 'bp' | 'sol') => ({ badge: { value, unit } }) as Parameters<typeof extremes>[0][number];
    expect(extremes([b(1, 'bp'), b(5, 'sol')])).toBeNull();
    expect(extremes([b(1, 'bp'), b(5, 'bp')])?.best.badge?.value).toBe(5);
  });
});
