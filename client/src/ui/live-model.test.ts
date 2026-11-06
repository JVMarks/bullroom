import { describe, expect, it } from 'vitest';
import type { LiveBrief, LiveExposure, LiveState, LiveTicket } from '../../../shared/core/types';
import { approveEnabled, chipView, dataBadge, money, outcomeFrom, dayRows, exposureLine, haltCopy, originProblem, screenFor, ticketView } from './live-model';

const NOW = 1_000_000;
const ticket = (over: Partial<LiveTicket> = {}): LiveTicket => ({
  id: 't_1', kind: 'arbitrage', pair: 'BTC/USDT', buyOn: 'binance', sellOn: 'bybit', sizeUsd: 20, quotedAsk: 76128, quotedBid: 76265, limitAsk: 76204.1, limitBid: 76341.8, netPct: 0.06, buyFee: 0.001, sellFee: 0.001,
  createdAt: NOW - 6000, expiresAt: NOW + 14_000, fingerprint: 'f', challenge: 'c', ...over,
});
const state = (over: Partial<LiveState> = {}): LiveState => ({
  armed: true, sandbox: false, halted: null, exposures: [], ticket: null, blocked: [], passkey: { registered: true, registerOpen: false }, releaseChallenge: null,
  today: { pnlUsd: 0, trades: 0, expired: 0, refused: 0 }, limits: { maxTradeUsd: 20, dailyLossLimitUsd: 10, tradesPerDay: 5 }, balances: {}, balanceAt: null, fills: [], ...over,
});
const expo = (over: Partial<LiveExposure> = {}): LiveExposure => ({ exchange: 'binance', pair: 'BTC/USDT', asset: 'BTC', side: 'long', amount: 0.00026, price: 76128, ...over });

describe('ficha', () => {
  it('mostra rota, tamanho, faixa de preço, líquido e prazo', () => {
    const v = ticketView(ticket(), NOW, 'pt-BR');
    expect(v.route).toBe('BTC/USDT: compra na Binance, vende na Bybit');
    expect(v.seconds).toBe(14);
    expect(v.left).toBeCloseTo(0.7);
    const rows = Object.fromEntries(v.rows.map((r) => [r.label, r.value]));
    expect(rows.Tamanho).toBe('US$ 20,00');
    expect(rows['Compra até']).toBe('76.204,1');
    expect(rows['Vende a partir de']).toBe('76.341,8');
    expect(rows['Líquido estimado, com as duas taxas']).toBe('0,06%');
    expect(v.warning).toContain('só uma perna');
  });
  it('líquido negativo mantém o sinal', () => {
    expect(ticketView(ticket({ netPct: -0.2 }), NOW, 'pt-BR').rows.find((r) => r.label.startsWith('Líquido'))?.value).toBe('−0,20%');
  });
  it('prazo nunca fica negativo', () => {
    expect(ticketView(ticket({ expiresAt: NOW - 1 }), NOW, 'pt-BR')).toMatchObject({ seconds: 0, left: 0 });
  });
  it('desfazer diz o que faz, sem prometer líquido', () => {
    const v = ticketView(ticket({ kind: 'unwind', buyOn: undefined, sellOn: 'binance', amount: 0.00026 }), NOW, 'pt-BR');
    expect(v.title).toBe('Desfazer a exposição?');
    expect(v.route).toBe('BTC/USDT: vende 0,00026 BTC na Binance');
    expect(v.rows.map((r) => r.label)).toEqual(['Vende a partir de']);
    const buy = ticketView(ticket({ kind: 'unwind', sellOn: undefined, buyOn: 'okx', amount: 1 }), NOW, 'pt-BR');
    expect(buy.route).toBe('BTC/USDT: compra 1 BTC na OKX');
    expect(buy.rows.map((r) => r.label)).toEqual(['Compra até']);
  });
  it('aprovar só libera depois de 1,5 s: dá tempo de ler, e o clique reflexo não vale', () => {
    expect(approveEnabled(ticket({ createdAt: NOW - 1499 }), NOW)).toBe(false);
    expect(approveEnabled(ticket({ createdAt: NOW - 1500 }), NOW)).toBe(true);
    expect(approveEnabled(ticket({ createdAt: NOW - 30_000, expiresAt: NOW - 1 }), NOW)).toBe(false);
  });
});

describe('qual tela', () => {
  it('nada pendente: nenhuma', () => {
    expect(screenFor(state(), false, NOW)).toBeNull();
    expect(screenFor(null, false, NOW)).toBeNull();
    expect(screenFor(state({ armed: false, off: 'x' }), false, NOW)).toBeNull();
  });
  it('ficha aberta: tela da ficha; vencida, não', () => {
    expect(screenFor(state({ ticket: ticket() }), false, NOW)).toBe('ticket');
    expect(screenFor(state({ ticket: ticket({ expiresAt: NOW - 1 }) }), false, NOW)).toBeNull();
  });
  it('exposição não fecha, mesmo se pediram para fechar', () => {
    expect(screenFor(state({ halted: 'x', exposures: [expo()] }), true, NOW)).toBe('halt');
  });
  it('ficha de desfazer vem por cima da exposição', () => {
    expect(screenFor(state({ halted: 'x', exposures: [expo()], ticket: ticket({ kind: 'unwind' }) }), false, NOW)).toBe('ticket');
  });
  it('parada sem exposição mostra e pode ser fechada', () => {
    expect(screenFor(state({ halted: 'x' }), false, NOW)).toBe('halt');
    expect(screenFor(state({ halted: 'x' }), true, NOW)).toBeNull();
  });
});

describe('parada', () => {
  it('quantidade conhecida, nos dois lados', () => {
    expect(exposureLine(expo(), 'pt-BR')).toBe('0,00026 BTC comprados na Binance, sem a venda.');
    expect(exposureLine(expo({ side: 'short', exchange: 'bybit' }), 'pt-BR')).toBe('0,00026 BTC vendidos na Bybit, sem a compra.');
  });
  it('quantidade desconhecida manda olhar na corretora', () => {
    expect(exposureLine(expo({ amount: null }), 'pt-BR')).toBe('Não deu para saber quanto executou na Binance. Confira na corretora.');
  });
  it('com exposição, título de exposição e botão de quem resolveu', () => {
    expect(haltCopy(state({ halted: 'Uma perna não casou.', exposures: [expo()] }))).toMatchObject({ title: 'Tudo parado: uma perna não saiu', release: 'Já resolvi na corretora', closable: false });
  });
  it('sem exposição, diz o motivo e pode fechar', () => {
    expect(haltCopy(state({ halted: 'Parada geral acionada por você.' }))).toMatchObject({ title: 'Tudo parado', detail: 'Parada geral acionada por você.', release: 'Voltar a operar', closable: true });
  });
});

describe('selo', () => {
  const brief = (over: Partial<LiveBrief> = {}): LiveBrief => ({ armed: true, sandbox: false, halted: false, exposures: 0, ticketOpen: false, rev: 1, ...over });
  it('desarmado não aparece', () => {
    expect(chipView(brief({ armed: false }))).toBeNull();
    expect(chipView(undefined)).toBeNull();
  });
  it('real e teste nunca se confundem', () => {
    expect(chipView(brief())).toEqual({ tag: 'REAL', tone: 'real', text: 'armado' });
    expect(chipView(brief({ sandbox: true }))).toEqual({ tag: 'TESTE', tone: 'test', text: 'armado' });
  });
  it('parado e ficha aparecem no selo', () => {
    expect(chipView(brief({ halted: true }))?.text).toBe('PARADO');
    expect(chipView(brief({ ticketOpen: true }))?.text).toBe('ficha');
  });
});

describe('dia', () => {
  it('prejuízo aparece com sinal e tom; fichas vencidas também', () => {
    const rows = dayRows(state({ today: { pnlUsd: -0.12, trades: 2, expired: 7, refused: 1 } }), 'pt-BR');
    expect(rows[0]).toEqual({ label: 'Hoje', value: '−US$ 0,12', tone: 'loss' });
    expect(rows.map((r) => r.value)).toEqual(expect.arrayContaining(['2 de 5', '7', '1', 'US$ 20', 'US$ 10']));
  });
});

describe('números que não enganam', () => {
  it('perda pequena não vira 0,00', () => {
    expect(money(-0.004, 'pt-BR')).toBe('−US$ 0,0040');
    expect(money(0.004, 'pt-BR')).toBe('+US$ 0,0040');
    expect(money(0, 'pt-BR')).toBe('US$ 0,00');
    expect(money(-0.12, 'pt-BR')).toBe('−US$ 0,12');
  });
  it('com o modo real armado, o topo não diz "só leitura"', () => {
    const armed = { armed: true, sandbox: false, halted: false, exposures: 0, ticketOpen: false, rev: 1 };
    expect(dataBadge(false, undefined)).toBe('LIVE · READ-ONLY');
    expect(dataBadge(false, { ...armed, armed: false })).toBe('LIVE · READ-ONLY');
    expect(dataBadge(false, armed)).toBe('LIVE');
    expect(dataBadge(true, armed)).toBe('SIMULATED');
  });
});

describe('endereço', () => {
  it('a passkey só existe em localhost: 127.0.0.1 precisa de aviso', () => {
    expect(originProblem('localhost')).toBeNull();
    expect(originProblem('127.0.0.1')).toContain('localhost');
  });
});

describe('depois de aprovar', () => {
  const filled = { status: 'filled', base: 0.00026, buyAvg: 76128, sellAvg: 76265, feesUsd: 0.04, pnlUsd: -0.004, partial: false, feeEstimated: false };
  it('executada mostra o que aconteceu, com prejuízo em vermelho', () => {
    const o = outcomeFrom({ ok: true, value: { ok: true, execution: filled } }, 'pt-BR');
    expect(o).toMatchObject({ title: 'Ordem executada nas duas pernas', tone: 'loss', note: null });
    expect(o?.rows.find((r) => r.label.startsWith('Resultado'))).toEqual({ label: 'Resultado, com as taxas', value: '−US$ 0,0040', tone: 'loss' });
  });
  it('parcial e taxa estimada são ditas', () => {
    const o = outcomeFrom({ ok: true, value: { execution: { ...filled, partial: true, feeEstimated: true } } }, 'pt-BR');
    expect(o?.title).toBe('Executada em parte, nas duas pernas');
    expect(o?.note).toContain('taxa pública');
  });
  it('recusa da trava diz o motivo que veio do núcleo', () => {
    expect(outcomeFrom({ ok: false, details: ['O preço saiu da faixa aprovada: nada foi enviado.'] }, 'pt-BR')).toEqual({ title: 'Não executou', tone: 'zero', rows: [], note: 'O preço saiu da faixa aprovada: nada foi enviado.' });
  });
  it('nada executou diz por quê', () => {
    expect(outcomeFrom({ ok: true, value: { execution: { status: 'no_fill', reasons: ['As ordens expiraram.'] } } }, 'pt-BR')).toMatchObject({ title: 'Nada executou', note: 'As ordens expiraram.' });
  });
  it('exposição não vira cartão: a tela de parada já conta', () => {
    expect(outcomeFrom({ ok: true, value: { execution: { status: 'imbalanced' } } }, 'pt-BR')).toBeNull();
    expect(outcomeFrom({ ok: true, value: { execution: { status: 'unknown' } } }, 'pt-BR')).toBeNull();
    expect(outcomeFrom({ ok: true, value: { unwind: { status: 'unknown' } } }, 'pt-BR')).toBeNull();
  });
  it('desfazer: feito, sem execução, recusado', () => {
    expect(outcomeFrom({ ok: true, value: { unwind: { status: 'done', filled: 0.1, average: 100 } } }, 'pt-BR')).toMatchObject({ title: 'Ordem de desfazer executada', note: 'Tudo continua parado até você liberar.' });
    expect(outcomeFrom({ ok: true, value: { unwind: { status: 'done', filled: 0, average: 0 } } }, 'pt-BR')?.title).toBe('A ordem de desfazer não executou');
    expect(outcomeFrom({ ok: true, value: { unwind: { status: 'rejected', message: 'saldo' } } }, 'pt-BR')).toMatchObject({ title: 'A corretora recusou o desfazer', note: 'saldo' });
  });
});
