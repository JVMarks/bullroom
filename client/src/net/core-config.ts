// Corretoras e pares do núcleo local do OpenSpread: GET /v1/config, POST /v1/check (confere sem gravar) e
// PUT /v1/config (grava e aplica). O núcleo só aceita estes pedidos vindos do Bullroom local.
import type { CheckResult, ConfigInfo, CoreConfig, EngineBot, LiveState, NostrEvent, NostrInfo, NostrThread, UnsignedEvent, ZapInvoice } from '../../../shared/core/types';
import { CORE_BASE } from '../../../shared/core/to-office';

export { CORE_BASE };

export type CoreFailure = 'offline' | 'invalid' | 'busy' | 'error';
export type CoreReply<T> = { ok: true; value: T } | { ok: false; kind: CoreFailure; details: string[] };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

async function call<T>(fetchImpl: FetchLike, path: string, init?: RequestInit): Promise<CoreReply<T>> {
  let r: Response;
  try {
    r = await fetchImpl(`${CORE_BASE}${path}`, { cache: 'no-store', ...init });
  } catch {
    return { ok: false, kind: 'offline', details: [] };
  }
  let body: unknown = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  if (r.ok) return { ok: true, value: body as T };
  const raw = (body as { details?: unknown } | null)?.details;
  // A trava responde com motivos: o que aconteceu e o que fazer.
  const reasons = (body as { reasons?: Array<{ message?: string; fix?: string }> } | null)?.reasons;
  const message = (body as { message?: unknown } | null)?.message;
  const details = Array.isArray(raw) ? raw.map(String) : Array.isArray(reasons) ? reasons.map((x) => [x.message, x.fix].filter(Boolean).join(' ')) : typeof message === 'string' ? [message] : [];
  const kind: CoreFailure = r.status === 422 ? 'invalid' : r.status === 429 ? 'busy' : 'error';
  return { ok: false, kind, details: details.length ? details : [`HTTP ${r.status}`] };
}

export interface CoreConfigApi {
  info(): Promise<CoreReply<ConfigInfo>>;
  check(config: CoreConfig): Promise<CoreReply<CheckResult>>;
  save(config: CoreConfig): Promise<CoreReply<ConfigInfo>>;
}

/** Ligar e parar robôs simulados do motor de paper. */
export interface CoreEngineApi {
  start(req: { pair: string; exchanges: [string, string]; capitalUsd?: number }): Promise<CoreReply<EngineBot>>;
  stop(id: string): Promise<CoreReply<EngineBot>>;
}

/** Modo real. Aprovar e liberar levam a prova da passkey; o núcleo confere. */
export interface CoreLiveApi {
  state(): Promise<CoreReply<LiveState>>;
  approve(id: string, proof: unknown): Promise<CoreReply<unknown>>;
  reject(id: string): Promise<CoreReply<unknown>>;
  stop(): Promise<CoreReply<unknown>>;
  release(proof: unknown): Promise<CoreReply<unknown>>;
  unwind(index: number): Promise<CoreReply<unknown>>;
  registrationChallenge(): Promise<CoreReply<{ challenge: string; rpId: string }>>;
  register(body: unknown): Promise<CoreReply<unknown>>;
}

export function coreLiveApi(fetchImpl: FetchLike = (url, init) => fetch(url, init)): CoreLiveApi {
  const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const ticket = (id: string, action: string) => `/v1/live/tickets/${encodeURIComponent(id)}/${action}`;
  return {
    state: () => call<LiveState>(fetchImpl, '/v1/live'),
    approve: (id, proof) => call(fetchImpl, ticket(id, 'approve'), post({ proof })),
    reject: (id) => call(fetchImpl, ticket(id, 'reject'), post({})),
    stop: () => call(fetchImpl, '/v1/live/stop', post({})),
    release: (proof) => call(fetchImpl, '/v1/live/release', post({ proof })),
    unwind: (index) => call(fetchImpl, '/v1/live/unwind', post({ index })),
    registrationChallenge: () => call(fetchImpl, '/v1/live/passkey'),
    register: (body) => call(fetchImpl, '/v1/live/passkey', post(body)),
  };
}

export function coreEngineApi(fetchImpl: FetchLike = (url, init) => fetch(url, init)): CoreEngineApi {
  const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return {
    start: (req) => call<EngineBot>(fetchImpl, '/v1/engine/bots', post(req)),
    stop: (id) => call<EngineBot>(fetchImpl, `/v1/engine/bots/${encodeURIComponent(id)}/stop`, post({})),
  };
}

export function coreConfigApi(fetchImpl: FetchLike = (url, init) => fetch(url, init)): CoreConfigApi {
  const json = (method: string, config: CoreConfig): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config) });
  return {
    info: () => call<ConfigInfo>(fetchImpl, '/v1/config'),
    check: (config) => call<CheckResult>(fetchImpl, '/v1/check', json('POST', config)),
    save: (config) => call<ConfigInfo>(fetchImpl, '/v1/config', json('PUT', config)),
  };
}

/** Nostr: o núcleo prepara e confere; quem assina é a extensão do navegador. Nada aqui recebe chave privada. */
export interface CoreNostrApi {
  info(): Promise<CoreReply<NostrInfo>>;
  identity(pubkey: string): Promise<CoreReply<{ pubkey: string; npub: string }>>;
  prepare(analysisId: string, what: 'analysis' | 'result', locale: 'pt-BR' | 'en'): Promise<CoreReply<{ event: UnsignedEvent }>>;
  publish(event: NostrEvent): Promise<CoreReply<{ eventId: string; note: string }>>;
  thread(eventId: string): Promise<CoreReply<NostrThread>>;
  zapPrepare(req: { eventId: string; author: string; sats: number; comment: string }): Promise<CoreReply<{ event: UnsignedEvent }>>;
  zapInvoice(event: NostrEvent): Promise<CoreReply<ZapInvoice>>;
}

export function coreNostrApi(fetchImpl: FetchLike = (url, init) => fetch(url, init)): CoreNostrApi {
  const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return {
    info: () => call<NostrInfo>(fetchImpl, '/v1/nostr'),
    identity: (pubkey) => call(fetchImpl, '/v1/nostr/identity', post({ pubkey })),
    prepare: (analysisId, what, locale) => call(fetchImpl, '/v1/nostr/prepare', post({ analysisId, what, locale })),
    publish: (event) => call(fetchImpl, '/v1/nostr/publish', post({ event })),
    thread: (eventId) => call<NostrThread>(fetchImpl, `/v1/nostr/thread/${encodeURIComponent(eventId)}`),
    zapPrepare: (req) => call(fetchImpl, '/v1/nostr/zap/prepare', post(req)),
    zapInvoice: (event) => call<ZapInvoice>(fetchImpl, '/v1/nostr/zap/invoice', post({ event })),
  };
}
