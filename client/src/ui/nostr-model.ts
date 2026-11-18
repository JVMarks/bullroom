// Bullroom: regras do painel Nostr (conceito B, escolhido em 17/11/2026). Quem assina é a extensão do navegador
// (NIP-07); o núcleo prepara o evento, confere a assinatura e publica. Nada aqui vê chave privada nem paga nada.
import { tr } from '../../../shared/i18n';
import type { AnalysesBrief, NostrEvent, NostrInfo, NostrThread, UnsignedEvent, ZapInvoice } from '../../../shared/core/types';
import type { CoreNostrApi, CoreReply } from '../net/core-config';

/** O que a extensão (NIP-07) oferece em `window.nostr`. */
export interface Nip07 {
  getPublicKey(): Promise<string>;
  signEvent(event: UnsignedEvent): Promise<NostrEvent>;
}

/** A extensão, se houver uma em `window.nostr` com as duas funções. */
export function extensionOf(win: unknown): Nip07 | null {
  const n = (win as { nostr?: Partial<Nip07> } | null)?.nostr;
  return n && typeof n.getPublicKey === 'function' && typeof n.signEvent === 'function' ? (n as Nip07) : null;
}

/** npub1hcwcj…h9rq: começo e fim, o bastante para reconhecer. */
export function shortKey(key: string): string {
  return key.length > 16 ? `${key.slice(0, 8)}…${key.slice(-4)}` : key;
}

export function satsText(msat: number, locale: string): string {
  return tr('{0} sats', [new Intl.NumberFormat(locale).format(Math.floor(msat / 1000))]);
}

/** "⚡ 1 · 21 sats"; vazio sem zap. */
export function zapText(zaps: NostrThread['zaps'], locale: string): string {
  return zaps.count ? `⚡ ${zaps.count} · ${satsText(zaps.msat, locale)}` : '';
}

/** Idioma da nota publicada: português para quem usa o Bullroom em português, inglês para o resto. */
export function noteLocale(locale: string): 'pt-BR' | 'en' {
  return locale.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

export type Tone = 'open' | 'hit' | 'miss' | 'void';

export interface PublishedRow {
  analysisId: string;
  eventId: string;
  note: string;
  title: string;
  tone: Tone;
  tag: string;
  meta: string;
}

/** Venceu e falta publicar o resultado (em cima, em âmbar) e todas as publicadas, mais novas primeiro. */
export function publishedRows(info: NostrInfo, items: AnalysesBrief['items'] | undefined, ago: (at: number) => string): { pending: PublishedRow[]; rows: PublishedRow[] } {
  const byId = new Map((items ?? []).map((a) => [a.id, a]));
  const row = (p: NostrInfo['published'][number]): PublishedRow => {
    const a = byId.get(p.analysisId);
    const dir = a ? (a.direction === 'up' ? tr('alta') : tr('baixa')) : '';
    const r = a?.result;
    const [tone, tag]: [Tone, string] = !r ? (p.resultPending ? ['void', tr('venceu')] : ['open', tr('aberta')]) : r.status === 'void' ? ['void', tr('sem dados')] : r.hit ? ['hit', tr('acertou')] : ['miss', tr('errou')];
    const parts = [tr('publicada {0}', [ago(p.at)])];
    if (p.resultEventId) parts.push(tr('resultado publicado'));
    return { analysisId: p.analysisId, eventId: p.eventId, note: p.note, title: [p.pair, p.horizon, dir].filter(Boolean).join(' · '), tone, tag, meta: parts.join(' · ') };
  };
  return { pending: info.published.filter((p) => p.resultPending).map(row), rows: info.published.map(row) };
}

export interface ReplyRow {
  id: string;
  pubkey: string;
  who: string;
  /** Texto de terceiros: vai para a tela só como texto (textContent), nunca como HTML. */
  text: string;
}

export function replyRows(thread: NostrThread, ago: (at: number) => string): ReplyRow[] {
  return [...thread.replies].sort((a, b) => a.at - b.at).map((r) => ({ id: r.id, pubkey: r.pubkey, who: `${shortKey(r.npub)} · ${ago(r.at * 1000)}`, text: r.content }));
}

/** Link para a carteira da pessoa abrir a fatura. Só fatura da rede principal, sem nada estranho no meio. */
export function lightningHref(pr: string): string | null {
  return /^lnbc[0-9a-z]+$/i.test(pr) ? `lightning:${pr}` : null;
}

/** Link NIP-21: abre num cliente Nostr instalado. Sem site de terceiros no meio. */
export function noteHref(note: string): string | null {
  return /^note1[02-9ac-hj-np-z]+$/.test(note) ? `nostr:${note}` : null;
}

export const ZAP_AMOUNTS = [21, 100, 1000] as const;

export type Flow<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

const failure = <T>(r: CoreReply<T> & { ok: false }): { ok: false; message: string } => ({
  ok: false,
  message: r.kind === 'offline' ? tr('O núcleo do OpenSpread não respondeu.') : r.details.join(' '),
});

/** Pede a chave pública à extensão e avisa o núcleo. Recusa na extensão não muda nada. */
export async function connectFlow(ext: Nip07 | null, api: CoreNostrApi): Promise<Flow<string>> {
  if (!ext) return { ok: false, message: tr('Nenhuma extensão Nostr neste navegador.') };
  let pubkey: string;
  try {
    pubkey = await ext.getPublicKey();
  } catch {
    return { ok: false, message: tr('A extensão não liberou a chave pública. Nada mudou.') };
  }
  const r = await api.identity(pubkey);
  return r.ok ? { ok: true, value: r.value.npub } : failure(r);
}

/** Assina o evento já mostrado na prévia e publica. Se a pessoa recusar na extensão, nada sai. */
export async function publishFlow(ext: Nip07 | null, api: CoreNostrApi, event: UnsignedEvent): Promise<Flow<string>> {
  if (!ext) return { ok: false, message: tr('Nenhuma extensão Nostr neste navegador.') };
  let signed: NostrEvent;
  try {
    signed = await ext.signEvent(event);
  } catch {
    return { ok: false, message: tr('Você recusou na extensão. Nada foi publicado.') };
  }
  const r = await api.publish(signed);
  return r.ok ? { ok: true, value: r.value.note } : failure(r);
}

/** Pedido de zap assinado pela extensão; o núcleo devolve a fatura conferida. Quem paga é a carteira da pessoa. */
export async function zapFlow(ext: Nip07 | null, api: CoreNostrApi, req: { eventId: string; author: string; sats: number; comment: string }): Promise<Flow<ZapInvoice>> {
  if (!ext) return { ok: false, message: tr('Nenhuma extensão Nostr neste navegador.') };
  const prep = await api.zapPrepare(req);
  if (!prep.ok) return failure(prep);
  let signed: NostrEvent;
  try {
    signed = await ext.signEvent(prep.value.event);
  } catch {
    return { ok: false, message: tr('Você recusou na extensão. Nenhuma fatura foi pedida.') };
  }
  const inv = await api.zapInvoice(signed);
  return inv.ok ? { ok: true, value: inv.value } : failure(inv);
}
