// Bullroom: painel "Nostr" na gaveta da direita (conceito B). Quem você é e os relays em cima; em âmbar, o que venceu e
// falta publicar; depois as publicadas, com a thread de cada uma. Quem assina é a extensão do navegador (NIP-07): o
// núcleo prepara, confere e publica. Antes de assinar, a prévia mostra o texto exato. Zap: o núcleo confere a fatura
// e quem paga é a carteira da pessoa. Nada se mexe sozinho: busca ao abrir, depois de cada ação e a cada leitura do
// núcleo (no máximo a cada 10 s), e só redesenha quando algo muda.
import type { AnalysesBrief, NostrInfo, NostrThread, UnsignedEvent, ZapInvoice } from '../../../shared/core/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { coreConfigApi, coreNostrApi, type CoreConfigApi, type CoreNostrApi } from '../net/core-config';
import type { UiContext } from './context';
import { h } from './dom';
import { relativeTime } from './format';
import { connectFlow, extensionOf, lightningHref, noteHref, noteLocale, publishedRows, publishFlow, replyRows, satsText, shortKey, ZAP_AMOUNTS, zapFlow, zapText, type Nip07, type PublishedRow } from './nostr-model';

export const DEFAULT_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net'];
const REFRESH_MS = 10_000;

type Mode =
  | { kind: 'list' }
  | { kind: 'preview'; analysisId: string; what: 'analysis' | 'result'; event: UnsignedEvent }
  | { kind: 'thread'; row: PublishedRow; thread: NostrThread | null }
  | { kind: 'zap'; row: PublishedRow; eventId: string; author: string; who: string; sats: number }
  | { kind: 'invoice'; row: PublishedRow; invoice: ZapInvoice };

export class NostrView {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private info: NostrInfo | null = null;
  private offline = false;
  private fetchedAt = 0;
  private fetching = false;
  private mode: Mode = { kind: 'list' };
  private message: { text: string; error: boolean } | null = null;
  private busy = false;
  private sig = '';
  /** Comentário do zap: sobrevive ao redesenho quando a pessoa troca o valor. */
  private comment = '';
  /** Avisado quando a lista de publicadas muda (o painel Análises mostra o selo "no Nostr"). */
  onChange: (() => void) | null = null;

  constructor(
    private ctx: UiContext,
    private api: CoreNostrApi = coreNostrApi(),
    private configApi: CoreConfigApi = coreConfigApi(),
    private ext: () => Nip07 | null = () => extensionOf(window),
  ) {
    this.body = h('div', { class: 'ui-an__body ui-ns' });
    this.el = h('section', { class: 'ui-mk ui-an', attrs: { 'aria-label': tr('Nostr') } }, this.body);
  }

  /** Análises publicadas (null antes da primeira leitura ou com o Nostr desligado). */
  publishedIds(): Set<string> | null {
    return this.info?.enabled ? new Set(this.info.published.map((p) => p.analysisId)) : null;
  }

  open(): void {
    this.mode = { kind: 'list' };
    this.message = null;
    this.sig = '';
    void this.refresh(true);
    this.render();
  }

  /** Busca o estado do Nostr no núcleo. Sem pressa: no máximo a cada 10 s, a não ser depois de uma ação. */
  async refresh(force = false): Promise<void> {
    if (!this.ctx.store.core || this.fetching || (!force && Date.now() - this.fetchedAt < REFRESH_MS)) return;
    this.fetching = true;
    const r = await this.api.info();
    this.fetching = false;
    this.fetchedAt = Date.now();
    this.offline = !r.ok;
    const before = JSON.stringify(this.info?.published ?? null);
    if (r.ok) this.info = r.value;
    if (JSON.stringify(this.info?.published ?? null) !== before) this.onChange?.();
    this.ctx.invalidate();
  }

  /** Pedido do painel Análises: prepara a nota e abre a prévia. */
  async startPublish(analysisId: string, what: 'analysis' | 'result' = 'analysis'): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.message = null;
    const r = await this.api.prepare(analysisId, what, noteLocale(intlLocale()));
    this.busy = false;
    if (r.ok) this.mode = { kind: 'preview', analysisId, what, event: r.value.event };
    else this.say(r.kind === 'offline' ? tr('O núcleo do OpenSpread não respondeu.') : r.details.join(' '), true);
    this.sig = '';
    this.ctx.invalidate();
  }

  private say(text: string, error = false): void {
    this.message = { text, error };
    this.sig = '';
    this.ctx.invalidate();
  }

  private go(mode: Mode): void {
    this.mode = mode;
    this.message = null;
    this.sig = '';
    this.ctx.invalidate();
  }

  private async act(fn: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.sig = '';
    this.ctx.invalidate();
    try {
      await fn();
    } finally {
      this.busy = false;
      this.sig = '';
      this.ctx.invalidate();
    }
  }

  render(): void {
    if (!this.ctx.store.core) return this.paint('off', () => [h('p', { class: 'ui-mk__status', text: tr('O Nostr só existe com o núcleo ligado (?source=core).') })]);
    void this.refresh();
    if (!this.info) return this.paint(`wait${this.offline}`, () => [h('p', { class: 'ui-mk__status', text: this.offline ? tr('O núcleo do OpenSpread não respondeu.') : tr('Esperando o núcleo…') })]);
    const info = this.info;
    const items = this.ctx.store.coreState?.analyses?.items;
    const m = this.mode;
    const sig = JSON.stringify([info, m.kind === 'list' ? items : null, m, this.message, this.busy, !!this.ext(), Math.floor(Date.now() / 60_000)]);
    this.paint(sig, () => {
      const out: HTMLElement[] = [];
      if (m.kind === 'list') out.push(...this.list(info, items));
      else if (m.kind === 'preview') out.push(...this.preview(info, m));
      else if (m.kind === 'thread') out.push(...this.thread(info, m));
      else if (m.kind === 'zap') out.push(...this.zap(m));
      else out.push(...this.invoice(m));
      if (this.message) out.splice(m.kind === 'list' ? 0 : 1, 0, h('p', { class: `ui-rb__message${this.message.error ? ' is-error' : ''}`, attrs: { role: 'status' }, text: this.message.text }));
      return out;
    });
  }

  private paint(sig: string, build: () => HTMLElement[]): void {
    if (sig === this.sig) return;
    this.sig = sig;
    this.body.replaceChildren(...build());
  }

  private btn(text: string, onClick: () => void, accent = false): HTMLButtonElement {
    return h('button', { class: `ui-btn${accent ? ' ui-btn--accent' : ''}`, type: 'button', text, attrs: { disabled: this.busy }, on: { click: onClick } }) as HTMLButtonElement;
  }

  private back(label: string, onClick: () => void = () => this.go({ kind: 'list' })): HTMLElement {
    return h('button', { class: 'ui-ns__back', type: 'button', text: `‹ ${label}`, on: { click: onClick } });
  }

  private noExtension(): HTMLElement {
    return h(
      'div',
      { class: 'ui-ns__callout' },
      h('b', { text: tr('Nenhuma extensão Nostr neste navegador.') }),
      h('span', { text: tr('A extensão guarda a sua chave e assina cada publicação depois de você aprovar. O OpenSpread só recebe a chave pública. Exemplos: Alby, nos2x. Depois de instalar, recarregue a página.') }),
    );
  }

  private list(info: NostrInfo, items: AnalysesBrief['items'] | undefined): HTMLElement[] {
    const ext = this.ext();
    if (!info.enabled) {
      return [
        ...(ext ? [] : [this.noExtension()]),
        h('p', { class: 'ui-mk__hint', text: tr('Publique as suas análises assinadas pela sua chave Nostr, antes do resultado, e responda com o resultado quando vencerem. A assinatura prova quem publicou, não que a análise acertou.') }),
        h('p', { class: 'ui-mk__hint', text: tr('Relays: {0}', [DEFAULT_RELAYS.map((r) => r.replace('wss://', '')).join(', ')]) }),
        this.btn(tr('Ligar o Nostr'), () => void this.act(() => this.saveRelays(DEFAULT_RELAYS, true)), true),
        h('p', { class: 'ui-an__notice', text: tr('Nada é publicado sozinho: cada nota passa pela sua extensão. Publicação no Nostr é pública e não dá para apagar de verdade.') }),
      ];
    }
    const ago = (at: number) => relativeTime(at, Date.now());
    const { pending, rows } = publishedRows(info, items, ago);
    const out: HTMLElement[] = [];
    if (!ext) out.push(this.noExtension());
    out.push(
      h(
        'div',
        { class: 'ui-rb__head' },
        info.identity ? h('b', { class: 'ui-ns__key', text: shortKey(info.identity.npub), title: info.identity.npub }) : h('span', { class: 'ui-mk__hint', text: tr('Identidade não escolhida') }),
        ...(ext ? [this.btn(info.identity ? tr('Trocar') : tr('Conectar extensão'), () => void this.act(() => this.connect()), !info.identity)] : []),
      ),
    );
    for (const p of pending) {
      out.push(
        h(
          'article',
          { class: 'ui-rb__bot ui-ns__warn' },
          h('div', { class: 'ui-rb__head' }, h('b', { text: tr('Falta publicar o resultado') }), h('span', { class: `ui-an__tag is-${p.tone}`, text: p.tag })),
          h('p', { class: 'ui-an__meta', text: p.title }),
          ...(ext && info.identity ? [this.btn(tr('Publicar resultado'), () => void this.startPublish(p.analysisId, 'result'), true)] : []),
        ),
      );
    }
    out.push(h('h3', { class: 'ui-mk__label', text: tr('Publicadas') }));
    if (!rows.length) out.push(h('p', { class: 'ui-mk__hint', text: tr('Nenhuma ainda. No painel Análises, cada análise tem "Publicar no Nostr".') }));
    for (const r of rows) {
      out.push(
        h(
          'button',
          { class: 'ui-rb__bot ui-ns__row', type: 'button', on: { click: () => void this.openThread(r) } },
          h('span', { class: 'ui-rb__head' }, h('b', { text: r.title }), h('span', { class: `ui-an__tag is-${r.tone}`, text: r.tag })),
          h('span', { class: 'ui-an__meta', text: r.meta }),
        ),
      );
    }
    out.push(this.relays(info));
    out.push(h('p', { class: 'ui-an__notice', text: tr('A assinatura prova quem publicou, não que a análise acertou. Registro pessoal, não é recomendação.') }));
    return out;
  }

  private relays(info: NostrInfo): HTMLElement {
    const input = h('input', { class: 'ui-mk__input', attrs: { placeholder: 'wss://…', 'aria-label': tr('Novo relay'), spellcheck: 'false' } }) as HTMLInputElement;
    const add = () => {
      const url = input.value.trim();
      if (!url) return;
      void this.act(() => this.saveRelays([...info.relays, url], true));
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') add();
    });
    return h(
      'details',
      { class: 'ui-rb__more' },
      h('summary', { text: tr('Relays ({0})', [info.relays.length]) }),
      ...info.relays.map((r) =>
        h('div', { class: 'ui-rb__kv' }, h('span', { text: r }), h('button', { class: 'ui-ns__x', type: 'button', text: '×', attrs: { 'aria-label': tr('Tirar {0}', [r]), disabled: this.busy || info.relays.length < 2 }, on: { click: () => void this.act(() => this.saveRelays(info.relays.filter((x) => x !== r), true)) } })),
      ),
      h('div', { class: 'ui-rb__pair' }, input, this.btn(tr('Adicionar'), add)),
      this.btn(tr('Desligar o Nostr'), () => void this.act(() => this.saveRelays(info.relays, false))),
    );
  }

  /** Grava pelo config inteiro (GET e PUT /v1/config), como o painel Mercados. */
  private async saveRelays(relays: string[], enabled: boolean): Promise<void> {
    const cur = await this.configApi.info();
    if (!cur.ok) return this.say(cur.kind === 'offline' ? tr('O núcleo do OpenSpread não respondeu.') : cur.details.join(' '), true);
    const saved = await this.configApi.save({ ...cur.value.config, nostr: { enabled, relays } });
    if (!saved.ok) return this.say(saved.details.join(' '), true);
    await this.refresh(true);
  }

  private async connect(): Promise<void> {
    const r = await connectFlow(this.ext(), this.api);
    if (!r.ok) return this.say(r.message, true);
    await this.refresh(true);
    this.say(tr('Identidade: {0}', [shortKey(r.value)]));
  }

  private preview(info: NostrInfo, m: Extract<Mode, { kind: 'preview' }>): HTMLElement[] {
    const ext = this.ext();
    return [
      this.back(tr('Cancelar')),
      h('p', { class: 'ui-ns__alert', text: tr('Público e permanente. Relays podem guardar para sempre.') }),
      h('pre', { class: 'ui-ns__pre', text: m.event.content }),
      h('p', { class: 'ui-mk__hint', text: tr('Vai para: {0} · como {1}', [info.relays.map((r) => r.replace('wss://', '')).join(', '), info.identity ? shortKey(info.identity.npub) : '?']) }),
      ...(ext ? [] : [this.noExtension()]),
      h(
        'div',
        { class: 'ui-ns__acts' },
        this.btn(m.what === 'result' ? tr('Assinar e publicar o resultado') : tr('Assinar na extensão e publicar'), () => void this.act(() => this.publish(m.event)), true),
        this.btn(tr('Cancelar'), () => this.go({ kind: 'list' })),
      ),
    ];
  }

  private async publish(event: UnsignedEvent): Promise<void> {
    const r = await publishFlow(this.ext(), this.api, event);
    if (!r.ok) return this.say(r.message, true);
    this.mode = { kind: 'list' };
    await this.refresh(true);
    this.say(tr('Publicado. Pode levar alguns segundos para aparecer nos clientes Nostr.'));
  }

  private async openThread(row: PublishedRow): Promise<void> {
    this.go({ kind: 'thread', row, thread: null });
    await this.act(async () => {
      const r = await this.api.thread(row.eventId);
      if (this.mode.kind !== 'thread' || this.mode.row.eventId !== row.eventId) return;
      if (!r.ok) return this.say(r.kind === 'offline' ? tr('O núcleo do OpenSpread não respondeu.') : r.details.join(' '), true);
      this.mode = { kind: 'thread', row, thread: r.value };
    });
  }

  private thread(info: NostrInfo, m: Extract<Mode, { kind: 'thread' }>): HTMLElement[] {
    const locale = intlLocale();
    const out: HTMLElement[] = [this.back(tr('Nostr')), h('div', { class: 'ui-rb__head' }, h('b', { text: m.row.title }), h('span', { class: `ui-an__tag is-${m.row.tone}`, text: m.row.tag }))];
    const href = noteHref(m.row.note);
    if (!m.thread) {
      out.push(h('p', { class: 'ui-mk__status', text: tr('Lendo os relays…') }));
      return out;
    }
    const zaps = zapText(m.thread.zaps, locale);
    out.push(h('p', { class: 'ui-an__meta' }, h('span', { text: tr('{0} respostas', [m.thread.replies.length]) }), ...(zaps ? [h('span', { text: ' · ' }), h('span', { class: 'ui-ns__zap', text: zaps })] : [])));
    const ext = this.ext();
    for (const r of replyRows(m.thread, (at) => relativeTime(at, Date.now()))) {
      const mine = r.pubkey === info.identity?.pubkey;
      out.push(
        h(
          'div',
          { class: 'ui-ns__reply' },
          h('span', { class: 'ui-ns__who', text: mine ? tr('você') : r.who }),
          h('p', { class: 'ui-ns__text', text: r.text }),
          ...(!mine && ext && info.identity ? [h('button', { class: 'ui-ns__x ui-ns__zap', type: 'button', text: tr('⚡ zap'), on: { click: () => this.startZap({ kind: 'zap', row: m.row, eventId: r.id, author: r.pubkey, who: r.who.split(' · ')[0], sats: ZAP_AMOUNTS[0] }) } })] : []),
        ),
      );
    }
    out.push(
      h(
        'div',
        { class: 'ui-ns__acts' },
        this.btn(tr('Atualizar'), () => void this.openThread(m.row)),
        ...(href ? [h('a', { class: 'ui-btn', attrs: { href }, text: tr('Abrir num cliente Nostr') })] : []),
      ),
      h('p', { class: 'ui-an__notice', text: tr('Respostas são de terceiros, mostradas como texto. Recibo de zap não é prova de pagamento.') }),
    );
    return out;
  }

  private startZap(m: Extract<Mode, { kind: 'zap' }>): void {
    this.comment = '';
    this.go(m);
  }

  private zap(m: Extract<Mode, { kind: 'zap' }>): HTMLElement[] {
    const comment = h('input', { class: 'ui-mk__input', attrs: { placeholder: tr('Comentário (público, opcional)'), 'aria-label': tr('Comentário'), maxlength: '200' }, on: { input: () => (this.comment = comment.value) } }) as HTMLInputElement;
    comment.value = this.comment;
    const locale = intlLocale();
    return [
      this.back(tr('Thread'), () => void this.openThread(m.row)),
      h('p', { class: 'ui-mk__hint', text: tr('Zap para {0}', [m.who]) }),
      h(
        'div',
        { class: 'ui-ns__acts' },
        ...ZAP_AMOUNTS.map((s) => h('button', { class: `ui-btn ui-ns__amount${s === m.sats ? ' is-on' : ''}`, type: 'button', text: new Intl.NumberFormat(locale).format(s), attrs: { 'aria-pressed': s === m.sats ? 'true' : 'false' }, on: { click: () => this.go({ ...m, sats: s }) } })),
      ),
      comment,
      this.btn(tr('Assinar pedido e gerar fatura'), () => void this.act(() => this.requestZap(m, comment.value)), true),
      h('p', { class: 'ui-an__notice', text: tr('O pedido de zap é público. O OpenSpread confere a fatura; quem paga é você, na sua carteira.') }),
    ];
  }

  private async requestZap(m: Extract<Mode, { kind: 'zap' }>, comment: string): Promise<void> {
    const r = await zapFlow(this.ext(), this.api, { eventId: m.eventId, author: m.author, sats: m.sats, comment: comment.trim() });
    if (!r.ok) return this.say(r.message, true);
    this.mode = { kind: 'invoice', row: m.row, invoice: r.value };
  }

  private invoice(m: Extract<Mode, { kind: 'invoice' }>): HTMLElement[] {
    const href = lightningHref(m.invoice.pr);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(m.invoice.pr);
        this.say(tr('Fatura copiada.'));
      } catch {
        this.say(tr('Não deu para copiar. Selecione a fatura e copie à mão.'), true);
      }
    };
    return [
      this.back(tr('Thread'), () => void this.openThread(m.row)),
      h('div', { class: 'ui-rb__kv' }, h('span', { text: tr('Valor da fatura') }), h('span', { text: `${satsText(m.invoice.msat, intlLocale())} ✓` })),
      h('p', { class: 'ui-ns__pre ui-ns__pr', text: m.invoice.pr }),
      h('div', { class: 'ui-ns__acts' }, ...(href ? [h('a', { class: 'ui-btn ui-btn--accent', attrs: { href }, text: tr('Abrir na minha carteira') })] : []), this.btn(tr('Copiar fatura'), () => void copy())),
      h('p', { class: 'ui-an__notice', text: tr('Quem paga é você, na sua carteira. O zap aparece quando o recibo chegar aos relays.') }),
    ];
  }
}
