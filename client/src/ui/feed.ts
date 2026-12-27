// Feed de atividade (painel inferior recolhível): últimos eventos do escritório, do mais antigo ao mais recente.
import { partsKey } from '../../../shared/appearance';
import type { AgentInfo, FeedItem } from '../../../shared/types';
import { createAvatar, createAvatarPlaceholder, updateAvatar } from './avatar';
import type { UiComponent, UiContext } from './context';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { formatClock } from './format';
import { ICONS } from './icons';
import { feedMatches, type FeedFilter } from './deals-model';
import { shellDoneKind, tradingOffice } from './model';
import { officeIsEmpty } from './overlays';
import { createAccountChip, updateAccountChip } from './widgets';
import { intlLocale, tr } from '../../../shared/i18n';
import { formatPnl, pnlTone } from '../../../shared/trading/rules';

const VISIBLE = 50;
/** Nos modos de trading guarda mais, para um filtro raro (perdas) ainda ter o que mostrar. */
const KEPT_TRADING = 400;

type AgentMeta = Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'account' | 'parts'>;

export class FeedPanel implements UiComponent {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private rows: KeyedList<FeedItem>;
  private items: FeedItem[] = [];
  private pending: FeedItem[] = [];
  private pendingCounts = new Map<string | undefined, number>();
  private hovering = false;
  private scrolledUp = false;
  private newPill: HTMLButtonElement;
  private ticker: HTMLElement;
  private toggleBtn: HTMLButtonElement;
  private empty: HTMLElement;
  private filterNote: HTMLElement;
  /** Bullroom: filtro das operações (só em memória). */
  private only: FeedFilter = 'all';
  private chips: HTMLElement;
  /** Aparência/conta dos agentes com eventos guardados (o feed sobrevive à saída do agente). */
  private meta = new Map<string, AgentMeta>();

  constructor(private ctx: UiContext) {
    this.list = h('ol', { class: 'ui-feed__list', role: 'log', attrs: { 'aria-label': tr('Eventos recentes'), 'aria-live': 'off' } });
    this.rows = new KeyedList<FeedItem>(this.list, {
      key: (f) => f.id,
      create: (f) => this.createRow(f),
      update: (li, f) => this.updateRow(li, f),
    });
    this.empty = h('p', { class: 'ui-feed__empty', text: tr('Os eventos dos agentes aparecem aqui assim que acontecem.') });
    this.newPill = h('button', { class: 'ui-feed__new', type: 'button', hidden: true, on: { click: () => this.resume() } });
    this.ticker = h('span', { class: 'ui-feed__ticker', attrs: { 'aria-hidden': 'true' } });
    this.filterNote = h('span', { class: 'ui-feed__filter', hidden: true });
    const chip = (id: FeedFilter, text: string) => {
      const b = h('button', { class: 'ui-feed__chip', type: 'button', text, attrs: { 'aria-pressed': String(id === 'all') }, on: { click: () => this.setOnly(id) } });
      b.dataset.only = id;
      return b;
    };
    this.chips = h(
      'div',
      { class: 'ui-feed__chips', role: 'group', hidden: true, attrs: { 'aria-label': tr('Filtrar o feed') } },
      chip('all', tr('Tudo')),
      chip('closed', tr('Fechadas')),
      chip('gain', tr('Ganhos')),
      chip('loss', tr('Perdas')),
    );
    this.toggleBtn = h('button', { class: 'ui-icon-btn ui-icon-btn--sm', type: 'button', on: { click: () => ctx.togglePanel('feed') } });
    const scroller = h('div', { class: 'ui-feed__scroll' }, this.list, this.empty);
    // Abrir, fechar ou girar a tela muda a altura: isso não é o usuário rolando, e o fim da lista continua à vista.
    let height: number | null = null;
    const follow = () => {
      height = scroller.clientHeight;
      if (!this.scrolledUp) scroller.scrollTop = scroller.scrollHeight;
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(follow).observe(scroller);
    scroller.addEventListener('scroll', () => {
      if (height !== null && scroller.clientHeight !== height) return follow();
      this.scrolledUp = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 24;
      if (!this.scrolledUp && !this.hovering) this.flushSoon();
    });
    this.el = h(
      'section',
      { class: 'ui-panel ui-feed', attrs: { 'aria-label': tr('Feed de atividade'), id: 'ui-feed' } },
      h(
        'div',
        { class: 'ui-feed__head' },
        h('button', { class: 'ui-feed__title', type: 'button', on: { click: () => ctx.togglePanel('feed') } }, h('h2', { text: tr('Atividade') }), this.filterNote, this.ticker),
        this.newPill,
        this.chips,
        this.toggleBtn,
      ),
      scroller,
    );
    // Pausa a rolagem enquanto o mouse está sobre a lista.
    // Só mouse: um toque também gera "mouseenter", e a pausa nunca acabava no celular.
    scroller.addEventListener('pointerenter', (e) => (this.hovering = e.pointerType === 'mouse'));
    scroller.addEventListener('pointerleave', () => {
      this.hovering = false;
      this.flushSoon();
    });

    ctx.store.on('feed', (fresh) => {
      this.appendPending(fresh);
      ctx.invalidate();
    });
    this.appendPending(ctx.store.feed.slice(-VISIBLE));
    // Partidas e apostas resolvidas no escritório (vida social) entram no feed como eventos locais.
    ctx.world.onSocialEvent?.((e) => {
      const a = ctx.agent(e.agentId);
      if (!a) return;
      this.appendPending([{
        id: e.id,
        agentId: a.id,
        roomId: a.roomId,
        agentName: a.name,
        roomName: e.place,
        account: a.account,
        activity: { id: e.id, kind: 'other', icon: e.icon, text: e.text, at: e.at },
      }]);
      ctx.invalidate();
    });
  }

  render(): void {
    for (const a of this.ctx.store.snapshot?.agents ?? []) {
      const m = this.meta.get(a.id);
      if (!m || m.seed !== a.seed || m.account !== a.account || partsKey(m.parts) !== partsKey(a.parts)) {
        this.meta.set(a.id, { seed: a.seed, look: a.look, kind: a.kind, account: a.account, parts: a.parts });
      }
    }
    const open = this.ctx.isPanelOpen('feed');
    const paused = this.hovering || this.scrolledUp;
    if (this.pending.length && (!paused || !open)) this.flush();
    this.pruneMeta();

    // Filtro por conta da barra lateral: também vale para o feed.
    const hidden = this.ctx.prefs.hiddenAccounts;
    const filtering = hidden.length > 0;
    const visible = this.shown();
    const trading = tradingOffice(this.ctx.store.snapshot);
    setHidden(this.chips, !(open && trading && (!this.ctx.store.core || !!this.ctx.store.coreState?.engine)));
    const pending = filtering ? this.pending.filter((f) => this.visible(f)) : this.pending;
    let newCount = 0;
    for (const [account, count] of this.pendingCounts) if (!account || !hidden.includes(account)) newCount += count;
    setHidden(this.newPill, !(paused && newCount > 0 && open));
    if (newCount) setText(this.newPill, newCount === 1 ? tr('1 nova') : tr('{0} novas', [Math.min(newCount, 99)]));
    // Escritório vazio: o cartão central já explica; o feed só mostra o que houver de antes.
    setHidden(this.empty, visible.length > 0 || officeIsEmpty(this.ctx));
    setText(
      this.empty,
      filtering && this.items.length > 0
        ? tr('Nenhum evento das contas selecionadas.')
        : trading
          ? this.only !== 'all' && this.items.length
            ? tr('Nenhuma operação deste tipo ainda.')
            : this.ctx.store.core
            ? tr('Alertas de spread e operações simuladas aparecem aqui.')
            : tr('As operações aparecem aqui assim que acontecem.')
          : tr('Os eventos dos agentes aparecem aqui assim que acontecem.'),
    );
    setHidden(this.filterNote, !filtering);
    if (filtering) {
      const names = hidden.map((id) => this.ctx.account(id)?.name ?? id);
      setText(this.filterNote, 'filtrado');
      setTitle(this.filterNote, tr('Sem {0} (filtro da barra lateral)', [names.join(', ')]));
    }

    const latest = pending[pending.length - 1] ?? visible[visible.length - 1];
    setText(this.ticker, latest ? `${latest.agentName}: ${latest.activity.icon} ${latest.activity.text}` : '');
    this.toggleBtn.innerHTML = open ? ICONS.chevronDown : ICONS.chevronUp;
    const label = open ? tr('Recolher feed ( ] )') : tr('Abrir feed ( ] )');
    setAttr(this.toggleBtn, 'aria-label', label);
    setTitle(this.toggleBtn, label);
    setAttr(this.toggleBtn, 'aria-expanded', String(open));

    // Contas podem ter mudado de cor/nome (ou o filtro mudou): atualiza as linhas visíveis.
    if (open) this.rows.sync(visible);
  }

  /** Conta do evento: a do próprio item (servidor novo) ou a do agente, se já apareceu. */
  private accountOf(f: FeedItem): string | undefined {
    return f.account ?? this.meta.get(f.agentId)?.account ?? this.ctx.agent(f.agentId)?.account;
  }

  /** O que a lista mostra agora: filtro de contas e, no Bullroom, o das operações. */
  private shown(): FeedItem[] {
    const accounts = this.ctx.prefs.hiddenAccounts.length > 0;
    if (!accounts && this.only === 'all') return this.items.slice(-VISIBLE);
    return this.items.filter((f) => (!accounts || this.visible(f)) && feedMatches(f.activity, this.only)).slice(-VISIBLE);
  }

  private setOnly(only: FeedFilter): void {
    this.only = only;
    for (const b of this.chips.children as unknown as HTMLElement[]) setAttr(b, 'aria-pressed', String(b.dataset.only === only));
    this.resume();
  }

  private visible(f: FeedItem): boolean {
    const acc = this.accountOf(f);
    return !acc || !this.ctx.prefs.hiddenAccounts.includes(acc);
  }

  private appendPending(fresh: FeedItem[]): void {
    // A contagem por conta sobrevive ao descarte das pendências mais antigas.
    for (const f of fresh) {
      const account = this.accountOf(f);
      this.pendingCounts.set(account, (this.pendingCounts.get(account) ?? 0) + 1);
    }
    this.pending.push(...fresh.slice(-VISIBLE));
    this.pending = this.pending.slice(-VISIBLE);
    this.pruneMeta();
  }

  /** Esquece quem saiu do escritório e não tem mais evento guardado. */
  private pruneMeta(): void {
    const needed = new Set([...this.items, ...this.pending].map((f) => f.agentId));
    for (const a of this.ctx.store.snapshot?.agents ?? []) needed.add(a.id);
    for (const id of this.meta.keys()) if (!needed.has(id)) this.meta.delete(id);
  }

  private flush(): void {
    const known = new Set(this.items.map((f) => f.id));
    for (const f of this.pending) if (!known.has(f.id)) this.items.push(f);
    this.pending = [];
    this.pendingCounts.clear();
    this.items = this.items.slice(tradingOffice(this.ctx.store.snapshot) ? -KEPT_TRADING : -VISIBLE);
    this.pruneMeta();
    this.rows.sync(this.shown());
    const scroller = this.list.parentElement!;
    requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight;
    });
  }

  private flushSoon(): void {
    this.scrolledUp = false;
    this.ctx.invalidate();
  }

  private resume(): void {
    this.hovering = false;
    this.scrolledUp = false;
    this.flush();
    this.ctx.invalidate();
  }

  private createRow(f: FeedItem): HTMLElement {
    const m = this.meta.get(f.agentId) ?? this.metaFromStore(f.agentId);
    const avatar = m ? createAvatar(m, 'xs') : createAvatarPlaceholder('xs');
    const btn = h(
      'button',
      { class: 'ui-feed__row', type: 'button' },
      h('time', { class: 'ui-feed__time' }),
      avatar,
      h('span', { class: 'ui-feed__who' }),
      createAccountChip('sm'),
      h('span', { class: 'ui-feed__room' }),
      h('span', { class: 'ui-feed__icon', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-feed__text' }),
      h('span', { class: 'ui-feed__result', hidden: true }),
    );
    btn.addEventListener('click', () => {
      if (this.ctx.agent(f.agentId)) this.ctx.select({ type: 'agent', id: f.agentId }, { focus: true });
      else if (this.ctx.store.room(f.roomId)) this.ctx.select({ type: 'room', id: f.roomId }, { focus: true });
    });
    return h('li', { class: 'ui-feed__item' }, btn);
  }

  private updateRow(li: HTMLElement, f: FeedItem): void {
    const btn = li.firstElementChild as HTMLElement;
    const [time, avatar, who, chip, room, icon, text, result] = btn.children as unknown as HTMLElement[];
    const m = this.meta.get(f.agentId);
    setText(time, formatClock(f.activity.at));
    setAttr(time, 'datetime', new Date(f.activity.at).toISOString());
    if (m) updateAvatar(avatar, m, 'xs');
    setText(who, f.agentName);
    const acc = this.accountOf(f);
    updateAccountChip(chip, acc ? this.ctx.account(acc) : undefined, acc ?? '');
    // Bullroom: robô e corretora não têm conta do Claude Code (o chip "S"/"C" do habblaud sairia)
    setHidden(chip, !acc || tradingOffice(this.ctx.store.snapshot));
    setText(room, f.roomName);
    setText(icon, f.activity.icon);
    setText(text, f.activity.text);
    // Bullroom: sem a coluna da conta; e sem a da sala quando o texto já diz o par ("COMPRA USDT/USDC · ...")
    const trading = tradingOffice(this.ctx.store.snapshot);
    const said = trading && f.activity.text.includes(f.roomName);
    setHidden(room, said);
    // o resultado do motor de paper já vem no texto
    const value = f.agentId.startsWith('core:') ? undefined : f.activity.resultUsd;
    setHidden(result, value === undefined);
    if (value !== undefined) {
      setText(result, formatPnl(value, intlLocale()));
      result.className = `ui-feed__result is-${pnlTone(value)}`;
    }
    li.classList.toggle('is-trading', trading);
    li.classList.toggle('is-pair-said', said);
    li.classList.toggle('is-error', !!f.activity.error);
    li.classList.toggle('is-social', f.id.startsWith('social:'));
    // Fim de um shell (✅ terminou / ❌ falhou ou foi interrompido): linha com destaque próprio.
    const done = shellDoneKind(f.activity);
    li.classList.toggle('is-shell-ok', done === 'ok');
    li.classList.toggle('is-shell-fail', done === 'fail');
    const present = !!this.ctx.agent(f.agentId);
    li.classList.toggle('is-gone', !present);
    setTitle(btn, `${formatClock(f.activity.at)} · ${f.agentName} em ${f.roomName}\n${f.activity.text}${f.activity.detail ? `\n${f.activity.detail}` : ''}`);
  }

  private metaFromStore(id: string): AgentMeta | undefined {
    const a = this.ctx.agent(id);
    if (!a) return undefined;
    const m = { seed: a.seed, look: a.look, kind: a.kind, account: a.account, parts: a.parts };
    this.meta.set(id, m);
    return m;
  }
}
