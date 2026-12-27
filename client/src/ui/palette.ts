// Bullroom: paleta de comandos (Ctrl+K ou o botão do topo). Uma busca só para salas, robôs, painéis e câmera, que antes
// só existiam dentro de Configurações ou em atalhos que ninguém via. Só nos modos de trading.
import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h } from './dom';
import { ICONS } from './icons';
import { extremes, searchItems, type PaletteItem } from './palette-model';
import { tradingHeading, tradingStatusLabel } from './trading-labels';

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
/** Como o atalho aparece neste computador. */
export const PALETTE_KEYS = isMac ? '⌘ K' : 'Ctrl K';

export class Palette {
  readonly el: HTMLDialogElement;
  private input: HTMLInputElement;
  private list: HTMLElement;
  private empty: HTMLElement;
  private items: PaletteItem[] = [];
  private shown: PaletteItem[] = [];
  private active = 0;

  constructor(private ctx: UiContext) {
    this.input = h('input', {
      class: 'ui-pal__input',
      type: 'text',
      role: 'combobox',
      attrs: {
        placeholder: tr('Sala, robô, painel ou ação'),
        'aria-label': tr('Buscar ou abrir'),
        'aria-expanded': 'true',
        'aria-controls': 'ui-pal-list',
        'aria-autocomplete': 'list',
        autocomplete: 'off',
        spellcheck: 'false',
      },
      on: { input: () => this.search(), keydown: (e) => this.onKey(e) },
    });
    const icon = h('span', { class: 'ui-pal__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.search;
    this.list = h('div', { class: 'ui-pal__list', role: 'listbox', attrs: { id: 'ui-pal-list', 'aria-label': tr('Resultados') } });
    this.empty = h('p', { class: 'ui-pal__empty', role: 'status', hidden: true });
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-pal', attrs: { 'aria-label': tr('Buscar ou abrir') } },
      h('div', { class: 'ui-pal__head' }, icon, this.input, h('kbd', { class: 'ui-kbd', text: 'Esc' })),
      this.list,
      this.empty,
    );
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.el.close();
    });
  }

  get isOpen(): boolean {
    return this.el.open;
  }

  toggle(): void {
    if (this.el.open) return this.el.close();
    this.items = this.build();
    this.input.value = '';
    this.el.showModal();
    this.search();
    this.input.focus();
  }

  /** Os itens são montados ao abrir: a lista não muda de lugar enquanto a pessoa escolhe. */
  private build(): PaletteItem[] {
    const { ctx } = this;
    const live = !!ctx.store.core;
    const out: PaletteItem[] = [];
    const snap = ctx.store.snapshot;
    const agents = snap?.agents ?? [];

    const now = tr('Agora');
    const ends = extremes(agents);
    if (ends) {
      const go = (id: string) => () => ctx.select({ type: 'agent', id }, { focus: true });
      out.push({ id: 'now:best', group: now, label: tr('Ir até quem está melhor'), hint: ends.best.name, keywords: tr('ganho lucro maior'), run: go(ends.best.id) });
      out.push({ id: 'now:worst', group: now, label: tr('Ir até quem está pior'), hint: ends.worst.name, keywords: tr('perda prejuízo menor'), run: go(ends.worst.id) });
    }

    const rooms = tr('Salas');
    for (const r of snap?.rooms ?? []) out.push({ id: `room:${r.id}`, group: rooms, label: r.name, run: () => ctx.select({ type: 'room', id: r.id }, { focus: true }) });

    const panels = tr('Painéis');
    const panel = (id: string, label: string, hint: string, run: () => void, coreOnly = false) =>
      out.push({ id: `panel:${id}`, group: panels, label, hint, tag: coreOnly && !live ? tr('só ao vivo') : undefined, run });
    panel('spreads', tr('Spreads'), tr('Cada sala em 5 min, 1 h e 24 h'), () => ctx.toggleSpreads(true));
    panel('bubbles', tr('Bolhas'), tr('Tamanho é o capital, cor é o PL'), () => ctx.toggleBubbles(true));
    panel('markets', tr('Mercados'), tr('Corretoras, pares, alertas e taxas'), () => ctx.toggleMarkets(true), true);
    panel('robots', tr('Robôs'), tr('Ligar robôs simulados sobre o livro real'), () => ctx.toggleRobots(true), true);
    panel('analyses', tr('Análises'), tr('O que a IA registrou, com o acerto medido'), () => ctx.toggleAnalyses(true), true);
    panel('agenda', tr('Agenda e radar'), tr('Eventos com impacto e manchetes'), () => ctx.toggleAgenda(true), true);
    if (live) panel('ranking', tr('Ranking de carteiras'), tr('Melhores e piores carteiras on-chain'), () => ctx.toggleRanking(true), true);
    else panel('ranking', tr('Placar dos robôs'), tr('Melhores e piores, com os ejetados'), () => ctx.toggleRanking(true));
    panel('nostr', 'Nostr', tr('Publicar análises assinadas e receber zaps'), () => ctx.toggleNostr(true), true);
    panel('live', tr('Modo real'), tr('Ordens reais, limites e parada geral'), () => ctx.toggleLive(true), true);

    const actions = tr('Ações');
    const act = (id: string, label: string, run: () => void, shortcut?: string) => out.push({ id: `act:${id}`, group: actions, label, shortcut, run });
    act('overview', tr('Ver todas as salas'), () => ctx.camera('overview'), 'O');
    act('sidebar', tr('Mostrar ou ocultar o painel lateral'), () => ctx.togglePanel('sidebar'), '[');
    act('feed', tr('Mostrar ou ocultar o feed de atividade'), () => ctx.togglePanel('feed'), ']');
    act('settings', tr('Configurações'), () => ctx.toggleSettings());
    act('help', tr('Como ler a sala de trading'), () => ctx.openHelp(), '?');

    for (const a of agents) {
      const where = ctx.store.room(a.roomId)?.name ?? '';
      out.push({
        id: `agent:${a.id}`,
        group: tradingHeading(a) ?? tr('Na sala'),
        label: a.name,
        hint: [where, a.trading?.exchange, tradingStatusLabel(a)].filter(Boolean).join(' · '),
        keywords: a.trading?.strategy,
        searchOnly: true,
        run: () => ctx.select({ type: 'agent', id: a.id }, { focus: true }),
      });
    }
    return out;
  }

  private search(): void {
    const q = this.input.value;
    this.shown = searchItems(this.items, q);
    this.active = 0;
    // Com busca, vale a ordem da nota (sem títulos de grupo); sem busca, a lista vem agrupada.
    const grouped = !q.trim();
    const rows: HTMLElement[] = [];
    let last = '';
    this.shown.forEach((item, i) => {
      if (grouped && item.group !== last) rows.push(h('div', { class: 'ui-pal__group', role: 'presentation', text: item.group }));
      last = item.group;
      rows.push(
        h(
          'div',
          { class: 'ui-pal__row', role: 'option', attrs: { id: `ui-pal-${i}`, 'data-i': i }, on: { click: () => this.run(i), pointermove: () => this.setActive(i, false) } },
          h('span', { class: 'ui-pal__label', text: item.label }),
          item.hint ? h('span', { class: 'ui-pal__hint', text: item.hint }) : null,
          item.tag || !grouped ? h('span', { class: 'ui-pal__kind', text: item.tag ?? item.group }) : null,
          item.shortcut ? h('kbd', { class: 'ui-kbd', text: item.shortcut }) : null,
        ),
      );
    });
    this.list.replaceChildren(...rows);
    this.list.scrollTop = 0;
    this.empty.hidden = this.shown.length > 0;
    this.empty.textContent = this.shown.length ? '' : tr('Nada com “{0}”. Tente o nome de um robô, um par ou um painel.', [q.trim()]);
    this.setActive(0, false);
  }

  private setActive(i: number, scroll = true): void {
    this.active = i;
    for (const row of this.list.querySelectorAll<HTMLElement>('.ui-pal__row')) {
      const on = row.dataset.i === String(i);
      row.classList.toggle('is-active', on);
      row.setAttribute('aria-selected', String(on));
      if (on && scroll) row.scrollIntoView({ block: 'nearest' });
    }
    if (this.shown.length) this.input.setAttribute('aria-activedescendant', `ui-pal-${i}`);
    else this.input.removeAttribute('aria-activedescendant');
  }

  private onKey(e: KeyboardEvent): void {
    const n = this.shown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) this.setActive((this.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      this.run(this.active);
    }
  }

  private run(i: number): void {
    const item = this.shown[i];
    if (!item) return;
    // Fecha antes: o painel aberto pela ação precisa poder receber o foco.
    this.el.close();
    item.run();
  }
}
