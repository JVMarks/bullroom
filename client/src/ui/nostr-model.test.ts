import { describe, expect, it } from 'vitest';
import type { AnalysesBrief, NostrEvent, NostrInfo, UnsignedEvent } from '../../../shared/core/types';
import type { CoreNostrApi } from '../net/core-config';
import { connectFlow, extensionOf, lightningHref, noteHref, noteLocale, publishedRows, publishFlow, replyRows, shortKey, zapFlow, zapText, type Nip07 } from './nostr-model';

const EVENT: UnsignedEvent = { kind: 1, created_at: 1, tags: [], content: 'BTC/USDT · 24h' };
const SIGNED: NostrEvent = { ...EVENT, id: 'e'.repeat(64), pubkey: 'a'.repeat(64), sig: 'f'.repeat(128) };

function fakeApi(calls: string[]): CoreNostrApi {
  const ok = <T>(name: string, value: T) => {
    calls.push(name);
    return Promise.resolve({ ok: true as const, value });
  };
  return {
    info: () => ok('info', { enabled: true, relays: [], identity: null, published: [], notice: '' }),
    identity: (pubkey) => ok('identity', { pubkey, npub: 'npub1xyz' }),
    prepare: () => ok('prepare', { event: EVENT }),
    publish: () => ok('publish', { eventId: SIGNED.id, note: 'note1abc' }),
    thread: () => ok('thread', { replies: [], zaps: { count: 0, msat: 0 }, zappable: false }),
    zapPrepare: () => ok('zapPrepare', { event: { ...EVENT, kind: 9734 } }),
    zapInvoice: () => ok('zapInvoice', { pr: 'lnbc210n1xyz', msat: 21000 }),
  };
}
const ext = (refuse = false): Nip07 => ({
  getPublicKey: () => (refuse ? Promise.reject(new Error('no')) : Promise.resolve('a'.repeat(64))),
  signEvent: (e) => (refuse ? Promise.reject(new Error('User rejected')) : Promise.resolve({ ...e, id: 'e'.repeat(64), pubkey: 'a'.repeat(64), sig: 'f'.repeat(128) })),
});

describe('extensão Nostr (NIP-07)', () => {
  it('só conta como extensão quem tem getPublicKey e signEvent', () => {
    expect(extensionOf({})).toBeNull();
    expect(extensionOf({ nostr: { getPublicKey: () => 1 } })).toBeNull();
    expect(extensionOf({ nostr: ext() })).not.toBeNull();
  });
  it('sem extensão, nada é pedido ao núcleo', async () => {
    const calls: string[] = [];
    expect((await connectFlow(null, fakeApi(calls))).ok).toBe(false);
    expect((await publishFlow(null, fakeApi(calls), EVENT)).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it('recusa na extensão não publica', async () => {
    const calls: string[] = [];
    const r = await publishFlow(ext(true), fakeApi(calls), EVENT);
    expect(r).toEqual({ ok: false, message: 'Você recusou na extensão. Nada foi publicado.' });
    expect(calls).toEqual([]);
  });
  it('assinado, publica e devolve o note', async () => {
    const calls: string[] = [];
    expect(await publishFlow(ext(), fakeApi(calls), EVENT)).toEqual({ ok: true, value: 'note1abc' });
    expect(calls).toEqual(['publish']);
  });
  it('conectar manda só a chave pública', async () => {
    const calls: string[] = [];
    expect(await connectFlow(ext(), fakeApi(calls))).toEqual({ ok: true, value: 'npub1xyz' });
    expect((await connectFlow(ext(true), fakeApi([]))).ok).toBe(false);
  });
  it('erro do núcleo vira o motivo dele', async () => {
    const api = { ...fakeApi([]), publish: () => Promise.resolve({ ok: false as const, kind: 'error' as const, details: ['Este não é o evento preparado.'] }) };
    expect(await publishFlow(ext(), api, EVENT)).toEqual({ ok: false, message: 'Este não é o evento preparado.' });
    const off = { ...fakeApi([]), publish: () => Promise.resolve({ ok: false as const, kind: 'offline' as const, details: [] }) };
    expect(await publishFlow(ext(), off, EVENT)).toEqual({ ok: false, message: 'O núcleo do OpenSpread não respondeu.' });
  });
});

describe('zap', () => {
  it('pede a fatura e não paga nada: só devolve a fatura e o link da carteira', async () => {
    const calls: string[] = [];
    const r = await zapFlow(ext(), fakeApi(calls), { eventId: 'e'.repeat(64), author: 'b'.repeat(64), sats: 21, comment: '' });
    expect(r).toEqual({ ok: true, value: { pr: 'lnbc210n1xyz', msat: 21000 } });
    expect(calls).toEqual(['zapPrepare', 'zapInvoice']);
    expect(lightningHref('lnbc210n1xyz')).toBe('lightning:lnbc210n1xyz');
  });
  it('recusa na extensão não pede fatura', async () => {
    const calls: string[] = [];
    expect((await zapFlow(ext(true), fakeApi(calls), { eventId: 'e'.repeat(64), author: 'b'.repeat(64), sats: 21, comment: '' })).ok).toBe(false);
    expect(calls).toEqual(['zapPrepare']);
  });
  it('link só para fatura da rede principal, sem nada estranho', () => {
    for (const bad of ['lntb10n1x', 'javascript:alert(1)', 'lnbc1 x', 'lnbc1x"><b>']) expect(lightningHref(bad), bad).toBeNull();
    expect(noteHref('note1qqqq')).toBe('nostr:note1qqqq');
    expect(noteHref('note1"x')).toBeNull();
  });
  it('valor do zap com a contagem', () => {
    expect(zapText({ count: 0, msat: 0 }, 'pt-BR')).toBe('');
    expect(zapText({ count: 2, msat: 1_121_000 }, 'pt-BR')).toBe('⚡ 2 · 1.121 sats');
  });
});

describe('publicadas', () => {
  const ago = (at: number) => `há ${(10_000 - at) / 1000} s`;
  const items: AnalysesBrief['items'] = [
    { id: 'a1', pair: 'ETH/USDT', model: 'claude', horizon: '4h', direction: 'down', conviction: 60, submittedAt: 0, expiresAt: 1, referencePrice: 3000, result: { status: 'resolved', hit: false, movePct: 0.42, resolvedAt: 1, plans: [] } },
    { id: 'a2', pair: 'BTC/USDT', model: 'codex', horizon: '1h', direction: 'up', conviction: 55, submittedAt: 0, expiresAt: 1, referencePrice: 76000, result: { status: 'resolved', hit: true, movePct: 0.02, resolvedAt: 1, plans: [] } },
  ];
  const info: NostrInfo = {
    enabled: true,
    relays: ['wss://relay.damus.io'],
    identity: { pubkey: 'a'.repeat(64), npub: 'npub1hcwcj72tlyk7thtyc8nq763vwrq5p2avnyeyrrlwxrzuvdl7j3usj4h9rq' },
    published: [
      { analysisId: 'a1', eventId: '1'.repeat(64), note: 'note1a', at: 5000, pair: 'ETH/USDT', horizon: '4h', resultEventId: null, resultPending: true },
      { analysisId: 'a2', eventId: '2'.repeat(64), note: 'note1b', at: 1000, pair: 'BTC/USDT', horizon: '1h', resultEventId: '3'.repeat(64), resultPending: false },
      { analysisId: 'a3', eventId: '4'.repeat(64), note: 'note1c', at: 0, pair: 'SOL/USDT', horizon: '24h', resultEventId: null, resultPending: false },
    ],
    notice: '',
  };
  it('o que venceu sem resultado publicado fica em cima até sair', () => {
    const { pending, rows } = publishedRows(info, items, ago);
    expect(pending.map((p) => p.analysisId)).toEqual(['a1']);
    expect(rows.map((r) => [r.title, r.tag, r.meta])).toEqual([
      ['ETH/USDT · 4h · baixa', 'errou', 'publicada há 5 s'],
      ['BTC/USDT · 1h · alta', 'acertou', 'publicada há 9 s · resultado publicado'],
      ['SOL/USDT · 24h', 'aberta', 'publicada há 10 s'],
    ]);
    expect(publishedRows({ ...info, published: [{ ...info.published[0], resultEventId: '9'.repeat(64), resultPending: false }] }, items, ago).pending).toEqual([]);
  });
  it('resposta de terceiros continua texto, em ordem de chegada', () => {
    const rows = replyRows({ replies: [{ id: 'r2', npub: 'npub1zz0abcdefghijm91a', pubkey: 'c'.repeat(64), at: 9, content: 'depois' }, { id: 'r1', npub: 'npub1q8xabcdefghij4k2f', pubkey: 'b'.repeat(64), at: 5, content: '<img src=x onerror=alert(1)>' }], zaps: { count: 0, msat: 0 }, zappable: false }, ago);
    expect(rows.map((r) => r.text)).toEqual(['<img src=x onerror=alert(1)>', 'depois']);
    expect(rows[0].who).toBe('npub1q8x…4k2f · há 5 s');
  });
  it('chave curta e idioma da nota', () => {
    expect(shortKey(info.identity!.npub)).toBe('npub1hcw…h9rq');
    expect(noteLocale('pt-BR')).toBe('pt-BR');
    expect(noteLocale('fr-FR')).toBe('en');
  });
});
