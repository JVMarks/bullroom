// Bullroom: placar dos robôs simulados no painel "Ranking". Os piores ficam ao lado dos melhores, e quem foi ejetado não some.
import { intlLocale, tr } from '../../../shared/i18n';
import { formatPnl, pnlTone } from '../../../shared/trading/rules';
import type { PnlTone } from '../../../shared/trading/types';
import type { UiContext } from './context';
import { rankBots, rankEnds, winRate, type RankedBot } from './deals-model';
import { h } from './dom';

const ENDS = 5;
const TONE_COLOR: Record<PnlTone, string> = { gain: '#4ade80', loss: '#f87171', zero: '#a1a9b8' };

export class Scoreboard {
  readonly el = h('div', { class: 'ui-sb' });
  private all = false;
  private sig = '';
  private hovering = false;

  constructor(private ctx: UiContext) {
    // com o mouse em cima, a ordem não muda debaixo do clique
    this.el.addEventListener('pointerenter', () => (this.hovering = true));
    this.el.addEventListener('pointerleave', () => {
      this.hovering = false;
      this.render();
    });
  }

  render(force = false): void {
    if (this.hovering && !force && this.sig) return;
    const ranked = rankBots(this.ctx.store.snapshot);
    const sig = JSON.stringify([ranked, this.all]);
    if (sig === this.sig && !force) return;
    this.sig = sig;
    if (!ranked.length) {
      this.el.replaceChildren(h('p', { class: 'ui-mk__status', text: tr('Nenhum robô em operação ainda.') }));
      return;
    }
    const pos = new Map(ranked.map((r, i) => [r.id, i + 1]));
    const { top, bottom, hidden } = this.all ? { top: ranked, bottom: [] as RankedBot[], hidden: 0 } : rankEnds(ranked, ENDS);
    const up = ranked.filter((r) => pnlTone(r.pnlUsd) === 'gain').length;
    const down = ranked.filter((r) => pnlTone(r.pnlUsd) === 'loss').length;
    const row = (r: RankedBot) => {
      const v = h('td', { class: 'ui-sb__pnl', text: formatPnl(r.pnlUsd, intlLocale()) });
      v.style.color = TONE_COLOR[pnlTone(r.pnlUsd)];
      const who = r.gone ? h('span', { class: 'ui-sb__name', text: r.name }) : h('button', { class: 'ui-link-btn ui-sb__name', type: 'button', text: r.name, on: { click: () => this.ctx.select({ type: 'agent', id: r.id }, { focus: true }) } });
      return h(
        'tr',
        {},
        h('td', { class: 'ui-sb__pos', text: String(pos.get(r.id)) }),
        h('td', {}, who, h('span', { class: 'ui-sb__pair', text: r.ejected ? `${r.pair} · ${tr('ejetado')}` : r.pair })),
        h('td', { class: 'ui-sb__win', text: winRate(r.wins, r.trades, (w, n) => tr('{0} de {1}', [w, n])) ?? '—' }),
        v,
      );
    };
    const table = (rows: RankedBot[], label: string) =>
      h(
        'table',
        { class: 'ui-sb__table', attrs: { 'aria-label': label } },
        h('thead', {}, h('tr', {}, h('th', { text: '#' }), h('th', { text: label }), h('th', { text: tr('Acerto') }), h('th', { text: tr('PL') }))),
        h('tbody', {}, ...rows.map(row)),
      );
    this.el.replaceChildren(
      h('p', { class: 'ui-sb__sum', text: tr('{0} com ganho · {1} com perda · {2} zerados', [up, down, ranked.length - up - down]) }),
      table(top, bottom.length ? tr('Melhores') : tr('Todos os robôs')),
      ...(hidden ? [h('button', { class: 'ui-link-btn ui-sb__more', type: 'button', text: tr('Ver os {0} do meio', [hidden]), on: { click: () => this.setAll(true) } })] : []),
      ...(bottom.length ? [table(bottom, tr('Piores'))] : []),
      ...(this.all && ranked.length > ENDS * 2 ? [h('button', { class: 'ui-link-btn ui-sb__more', type: 'button', text: tr('Só as pontas'), on: { click: () => this.setAll(false) } })] : []),
      h('p', { class: 'ui-mk__hint', text: tr('Dados simulados. Acerto alto com poucas operações costuma ser sorte, e quem perdeu fica na lista.') }),
    );
  }

  private setAll(on: boolean): void {
    this.all = on;
    this.render(true);
  }
}
