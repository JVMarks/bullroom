// Bullroom: modo real. Tela cheia para aprovar uma ficha ou resolver uma parada, e o painel "Modo real" na gaveta.
// Decisão do diretor (05/11/2026): tela cheia. Para não virar aprovação sem leitura: o foco começa em Recusar, nenhuma
// tecla aprova, Aprovar só libera depois de 1,5 s e o Windows Hello confirma cada ordem.
import type { LiveState } from '../../../shared/core/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { coreLiveApi, type CoreLiveApi, type CoreReply } from '../net/core-config';
import type { UiComponent, UiContext } from './context';
import { h, setHidden, setText } from './dom';
import { approveEnabled, dayRows, exposureLine, haltCopy, money, originProblem, outcomeFrom, screenFor, ticketView, type Outcome } from './live-model';
import { createPasskey, signChallenge } from './live-passkey';

/** O detalhe do modo real, buscado na rota protegida quando o resumo do núcleo muda. */
export class LiveStore {
  state: LiveState | null = null;
  private rev = -1;
  private fetching = false;
  /** Quem desenha, avisado quando o detalhe chega. */
  onChange: (() => void) | null = null;

  constructor(readonly api: CoreLiveApi = coreLiveApi()) {}

  sync(rev: number | undefined): void {
    if (rev === undefined || rev === this.rev || this.fetching) return;
    this.rev = rev;
    void this.refresh();
  }

  async refresh(): Promise<void> {
    this.fetching = true;
    const r = await this.api.state();
    this.fetching = false;
    if (r.ok) {
      this.state = r.value;
      this.onChange?.();
    }
  }
}

let shared: LiveStore | null = null;
export const liveStore = (): LiveStore => (shared ??= new LiveStore());

const failureText = (r: Extract<CoreReply<unknown>, { ok: false }>): string =>
  r.kind === 'offline' ? tr('O núcleo não respondeu. Nada foi confirmado: confira nas corretoras.') : r.details.join(' ');

/** Tela cheia: cobre tudo enquanto há ficha ou parada. */
export class LiveScreen implements UiComponent {
  readonly el: HTMLElement;
  private card: HTMLElement;
  private shownKey = '';
  private closedHalt = false;
  private busy = false;
  private message = '';
  /** O que aconteceu depois de aprovar: fica até a pessoa fechar. */
  private outcome: Outcome | null = null;
  private timer = 0;
  private bar: HTMLElement | null = null;
  private secs: HTMLElement | null = null;
  private approveBtn: HTMLButtonElement | null = null;

  constructor(
    private ctx: UiContext,
    private store: LiveStore = liveStore(),
  ) {
    this.card = h('div', { class: 'ui-lv__card', attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': tr('Modo real') } });
    this.el = h('div', { class: 'ui-lv', hidden: true, on: { keydown: (e) => this.onKey(e) } }, this.card);
    store.onChange = () => ctx.invalidate();
  }

  /** O atalho geral do Bullroom não passa daqui. Esc recusa a ficha, e nenhuma tecla aprova. */
  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      const t = this.store.state?.ticket;
      if (t && !this.busy) void this.reject(t.id);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...this.card.querySelectorAll<HTMLElement>('button:not([disabled])')];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  render(): void {
    if (!this.ctx.store.core) return;
    this.store.sync(this.ctx.store.coreState?.live?.rev);
    const s = this.store.state;
    const now = Date.now();
    if (!s?.halted) this.closedHalt = false;
    const kind = screenFor(s, this.closedHalt, now);
    if (kind !== 'ticket' && this.outcome) {
      setHidden(this.el, false);
      this.stopTimer();
      const key = `o:${JSON.stringify(this.outcome)}`;
      if (key !== this.shownKey) {
        this.shownKey = key;
        this.paintOutcome(this.outcome);
      }
      return;
    }
    setHidden(this.el, kind === null);
    if (kind === null || !s) {
      this.stopTimer();
      this.shownKey = '';
      return;
    }
    const key = kind === 'ticket' ? `t:${s.ticket?.id}` : `h:${s.halted}:${JSON.stringify(s.exposures)}:${this.message}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      if (kind === 'ticket') this.paintTicket(s);
      else this.paintHalt(s);
    }
    if (kind === 'ticket') this.tickTicket();
  }

  private button(text: string, cls: string, onClick: () => void): HTMLButtonElement {
    return h('button', { class: `ui-lv__btn ${cls}`, type: 'button', text, on: { click: onClick } });
  }

  private tag(s: LiveState): HTMLElement {
    return h('span', { class: `ui-lv__tag ${s.sandbox ? 'is-test' : 'is-real'}`, text: s.sandbox ? tr('TESTE: sem dinheiro') : 'REAL' });
  }

  private paintTicket(s: LiveState): void {
    const t = s.ticket;
    if (!t) return;
    this.message = '';
    const v = ticketView(t, Date.now(), intlLocale());
    this.secs = h('span', { class: 'ui-lv__secs', text: `${v.seconds} s` });
    this.bar = h('i', {});
    const problem = originProblem(location.hostname);
    this.approveBtn = this.button(tr('Aprovar com Windows Hello'), 'is-go', () => void this.approve());
    this.approveBtn.disabled = true;
    const reject = this.button(tr('Recusar'), '', () => void this.reject(t.id));
    this.card.replaceChildren(
      h('div', { class: 'ui-lv__top' }, this.tag(s), this.secs),
      h('h2', { class: 'ui-lv__title', text: v.title }),
      h('p', { class: 'ui-lv__route', text: v.route }),
      h('div', { class: 'ui-lv__timer' }, this.bar),
      ...v.rows.map((r) => h('div', { class: 'ui-lv__kv' }, h('span', { text: r.label }), h('b', { text: r.value }))),
      h('p', { class: 'ui-lv__small', text: v.warning }),
      ...(problem ? [h('p', { class: 'ui-lv__error', text: problem })] : []),
      h('p', { class: 'ui-lv__error', hidden: true, attrs: { role: 'alert' } }),
      h('div', { class: 'ui-lv__btns' }, this.approveBtn, reject),
      h('button', { class: 'ui-lv__stop', type: 'button', text: tr('Parar tudo'), on: { click: () => void this.stopAll() } }),
    );
    reject.focus();
    this.startTimer();
  }

  private tickTicket(): void {
    const t = this.store.state?.ticket;
    if (!t) return;
    const now = Date.now();
    const v = ticketView(t, now, intlLocale());
    if (this.secs) setText(this.secs, `${v.seconds} s`);
    if (this.bar) this.bar.style.transform = `scaleX(${v.left})`;
    if (this.approveBtn && !this.busy) this.approveBtn.disabled = !approveEnabled(t, now) || originProblem(location.hostname) !== null;
  }

  private startTimer(): void {
    if (this.timer) return;
    this.timer = window.setInterval(() => {
      this.tickTicket();
      const t = this.store.state?.ticket;
      if (t && Date.now() > t.expiresAt) this.ctx.invalidate();
    }, 250);
  }

  private stopTimer(): void {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
  }

  private say(text: string): void {
    const el = this.card.querySelector<HTMLElement>('[role="alert"]');
    if (el) {
      setText(el, text);
      setHidden(el, !text);
    }
  }

  private paintOutcome(o: Outcome): void {
    const close = this.button(tr('Entendi'), 'is-go', () => {
      this.outcome = null;
      this.ctx.invalidate();
    });
    this.card.replaceChildren(
      h('h2', { class: 'ui-lv__title', text: o.title }),
      ...o.rows.map((r) => h('div', { class: 'ui-lv__kv' }, h('span', { text: r.label }), h('b', { class: r.tone ? `is-${r.tone}` : '', text: r.value }))),
      ...(o.note ? [h('p', { class: 'ui-lv__small', text: o.note })] : []),
      h('div', { class: 'ui-lv__btns' }, close),
    );
    close.focus();
  }

  private paintHalt(s: LiveState): void {
    this.stopTimer();
    const locale = intlLocale();
    const copy = haltCopy(s);
    const release = this.button(copy.release, s.exposures.length ? '' : 'is-go', () => void this.release());
    this.card.replaceChildren(
      h('div', { class: 'ui-lv__top' }, this.tag(s)),
      h('h2', { class: 'ui-lv__title is-alert', text: copy.title }),
      h('p', { class: 'ui-lv__detail', text: copy.detail }),
      ...s.exposures.map((e, i) =>
        h(
          'div',
          { class: 'ui-lv__expo' },
          h('p', { text: exposureLine(e, locale) }),
          ...(e.amount === null ? [] : [this.button(tr('Propor desfazer'), 'is-go', () => void this.proposeUnwind(i))]),
        ),
      ),
      h('p', { class: 'ui-lv__small', text: s.exposures.length ? tr('Nada é desfeito sem a sua aprovação. Se resolver direto na corretora, confirme aqui.') : tr('Nenhuma ficha nova até você liberar.') }),
      h('p', { class: 'ui-lv__error', hidden: !this.message, text: this.message, attrs: { role: 'alert' } }),
      h('div', { class: 'ui-lv__btns' }, release, ...(copy.closable ? [this.button(tr('Fechar'), '', () => this.closeHalt())] : [])),
    );
    release.focus();
  }

  private closeHalt(): void {
    this.closedHalt = true;
    this.ctx.invalidate();
  }

  private async approve(): Promise<void> {
    const t = this.store.state?.ticket;
    if (!t || this.busy) return;
    this.busy = true;
    if (this.approveBtn) {
      this.approveBtn.disabled = true;
      setText(this.approveBtn, tr('Esperando o Windows Hello…'));
    }
    try {
      const proof = await signChallenge(t.challenge);
      const r = await this.store.api.approve(t.id, proof);
      this.outcome = outcomeFrom(r.ok ? r : { ok: false, details: [failureText(r)] }, intlLocale());
    } catch {
      this.say(tr('Windows Hello cancelado: nada foi enviado.'));
      if (this.approveBtn) setText(this.approveBtn, tr('Aprovar com Windows Hello'));
    } finally {
      this.busy = false;
      await this.store.refresh();
      this.ctx.invalidate();
    }
  }

  private async reject(id: string): Promise<void> {
    await this.store.api.reject(id);
    await this.store.refresh();
  }

  private async stopAll(): Promise<void> {
    await this.store.api.stop();
    await this.store.refresh();
  }

  private async proposeUnwind(index: number): Promise<void> {
    const r = await this.store.api.unwind(index);
    this.message = r.ok ? '' : failureText(r);
    this.shownKey = '';
    await this.store.refresh();
    this.ctx.invalidate();
  }

  private async release(): Promise<void> {
    const challenge = this.store.state?.releaseChallenge;
    if (!challenge || this.busy) return;
    this.busy = true;
    try {
      const r = await this.store.api.release(await signChallenge(challenge));
      this.message = r.ok ? '' : failureText(r);
    } catch {
      this.message = tr('Windows Hello cancelado: continua parado.');
    } finally {
      this.busy = false;
      this.shownKey = '';
      await this.store.refresh();
      this.ctx.invalidate();
    }
  }
}

/** O painel "Modo real" na gaveta: como armar, o dia e a parada geral. Só leitura, fora a parada e o registro da passkey. */
export class LiveView {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private sig = '';
  private message = '';

  constructor(
    private ctx: UiContext,
    private store: LiveStore = liveStore(),
  ) {
    this.body = h('div', { class: 'ui-lv-panel' });
    this.el = h('section', { class: 'ui-mk ui-rb', attrs: { 'aria-label': tr('Modo real') } }, this.body);
  }

  open(): void {
    this.sig = '';
    void this.store.refresh();
  }

  render(): void {
    const s = this.store.state;
    if (!this.ctx.store.core) return this.paintStatus(tr('O modo real só existe com o núcleo ligado (?source=core). A demonstração nunca envia ordem.'));
    if (!s) return this.paintStatus(tr('Esperando a primeira leitura do núcleo…'));
    const sig = JSON.stringify([s, this.message]);
    if (sig === this.sig) return;
    this.sig = sig;
    const locale = intlLocale();
    const kv = (k: string, v: string, cls = '') => h('div', { class: 'ui-rb__kv' }, h('span', { text: k }), h('span', { class: cls, text: v }));
    const howTo = h('p', { class: 'ui-mk__hint', text: tr('Para armar: crie live.json e exchange-keys.json ao lado do config, e ligue o núcleo com OPENSPREAD_LIVE=1. O README explica. Isto não é recomendação.') });
    if (!s.armed) {
      this.body.replaceChildren(h('p', { class: 'ui-mk__status', text: s.off ?? '' }), howTo);
      return;
    }
    const problem = originProblem(location.hostname);
    const assets = Object.entries(s.balances).flatMap(([ex, wallet]) => Object.entries(wallet).map(([asset, qty]) => kv(`${ex} · ${asset}`, new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(qty))));
    this.body.replaceChildren(
      h('p', { class: 'ui-rb__title' }, h('span', { class: `ui-lv__tag ${s.sandbox ? 'is-test' : 'is-real'}`, text: s.sandbox ? tr('TESTE: sem dinheiro') : 'REAL' })),
      ...(problem ? [h('p', { class: 'ui-lv__error', text: problem })] : []),
      ...(s.passkey.registered
        ? []
        : [
            h('p', { class: 'ui-rb__note', text: s.passkey.registerOpen ? tr('Registre a passkey: sem ela, nenhuma ficha é criada.') : tr('Sem passkey, nenhuma ficha é criada. Ligue o núcleo com OPENSPREAD_LIVE_REGISTER=1 para registrar.') }),
            ...(s.passkey.registerOpen ? [h('button', { class: 'ui-btn ui-btn--accent', type: 'button', text: tr('Registrar passkey'), on: { click: () => void this.register() } })] : []),
          ]),
      ...(this.message ? [h('p', { class: 'ui-rb__message', text: this.message })] : []),
      ...(s.halted ? [h('p', { class: 'ui-rb__note', text: s.halted })] : []),
      ...s.blocked.map((b) => h('p', { class: 'ui-rb__note', text: `${b.message} ${b.fix}` })),
      ...dayRows(s, locale).map((r) => kv(r.label, r.value, `is-${r.tone}`)),
      ...(assets.length ? [h('h3', { class: 'ui-mk__label', text: tr('Saldos nas corretoras') }), ...assets] : []),
      ...(s.fills.length
        ? [
            h('h3', { class: 'ui-mk__label', text: tr('Últimas operações') }),
            ...s.fills.slice(0, 8).map((f) => kv(`${f.pair} · ${new Date(f.at).toLocaleTimeString(locale)}${f.feeEstimated ? ` · ${tr('taxa estimada')}` : ''}`, money(f.pnlUsd, locale), f.pnlUsd < 0 ? 'is-loss' : 'is-gain')),
          ]
        : []),
      s.halted
        ? h('button', { class: 'ui-btn ui-btn--accent', type: 'button', text: tr('Voltar a operar'), on: { click: () => void this.release() } })
        : h('button', { class: 'ui-btn ui-lv__stop-panel', type: 'button', text: tr('Parar tudo'), on: { click: () => void this.stopAll() } }),
      h('p', { class: 'ui-rb__warn', text: tr('Dinheiro de verdade pode ser perdido. O limite diário é de software e uma queda de corretora pode ultrapassá-lo. Isto não é recomendação.') }),
    );
  }

  private paintStatus(text: string): void {
    if (this.sig === text) return;
    this.sig = text;
    this.body.replaceChildren(h('p', { class: 'ui-mk__status', text }));
  }

  private async stopAll(): Promise<void> {
    await this.store.api.stop();
    await this.store.refresh();
  }

  private async release(): Promise<void> {
    const challenge = this.store.state?.releaseChallenge;
    if (!challenge) return;
    try {
      const r = await this.store.api.release(await signChallenge(challenge));
      this.message = r.ok ? '' : failureText(r);
    } catch {
      this.message = tr('Windows Hello cancelado: continua parado.');
    }
    await this.store.refresh();
    this.ctx.invalidate();
  }

  private async register(): Promise<void> {
    const ch = await this.store.api.registrationChallenge();
    if (!ch.ok) {
      this.message = failureText(ch);
      this.ctx.invalidate();
      return;
    }
    try {
      const r = await this.store.api.register(await createPasskey(ch.value.challenge));
      this.message = r.ok ? tr('Passkey registrada.') : failureText(r);
    } catch {
      this.message = tr('Windows Hello cancelado: a passkey não foi registrada.');
    }
    await this.store.refresh();
    this.ctx.invalidate();
  }
}
