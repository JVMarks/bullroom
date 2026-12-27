// Bullroom: seções "De onde vem o spread" e "Preços agora" do cartão da sala ao vivo. A placa mostra um número só; aqui
// ele abre na conta inteira, para a pessoa ver o que as taxas levam. Só com ?source=core.
import { exchangeName } from '../../../shared/core/to-office';
import { intlLocale, tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h } from './dom';
import { priceDigits } from '../../../shared/trading/rules';
import { routeOf, routePrices } from './route-model';

export class RouteView {
  readonly why: HTMLElement;
  readonly prices: HTMLElement;
  private sig = '';

  constructor(private ctx: UiContext) {
    this.why = h('div', { class: 'ui-rt' });
    this.prices = h('div', { class: 'ui-rt' });
  }

  /** false quando a sala não é de um par do núcleo: as duas seções ficam escondidas. */
  render(roomId: string): boolean {
    const pair = roomId.startsWith('core:room:') ? roomId.slice('core:room:'.length) : null;
    const state = pair ? this.ctx.store.coreState?.pairs.find((p) => p.pair === pair) : undefined;
    if (!pair || !state) return false;
    const route = routeOf(state);
    const prices = routePrices(state);
    const sig = JSON.stringify([route, prices, pair]);
    if (sig === this.sig) return true;
    this.sig = sig;

    const locale = intlLocale();
    const digits = priceDigits(prices[0]?.ask ?? 1);
    const price = (n: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
    const pct = (n: number) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3, signDisplay: 'exceptZero' }).format(n)}%`;
    const tone = (n: number) => (n > 0 ? ' is-up' : n < 0 ? ' is-down' : '');

    if (!route) this.why.replaceChildren(h('p', { class: 'ui-mk__hint', text: tr('Sem rota agora: é preciso ter cotação em duas corretoras.') }));
    else {
      const buy = exchangeName(route.buyOn);
      const sell = exchangeName(route.sellOn);
      const line = (label: string, value: string | HTMLElement, cls = '') => h('div', { class: `ui-rt__line${cls}` }, h('dt', { text: label }), typeof value === 'string' ? h('dd', { text: value }) : h('dd', {}, value));
      const rows = [
        line(tr('Diferença de preço'), pct(route.gross)),
        line(tr('Taxa de compra na {0}', [buy]), pct(route.buyFee)),
        line(tr('Taxa de venda na {0}', [sell]), pct(route.sellFee)),
      ];
      if (route.withdraw !== null) rows.push(line(tr('Saque de {0}', [route.withdrawAsset ?? '']), pct(route.withdraw)));
      else if (route.withdrawMissing)
        rows.push(line(tr('Saque de {0}', [route.withdrawAsset ?? '']), h('button', { class: 'ui-link-btn', type: 'button', text: tr('informar taxa'), on: { click: () => this.ctx.toggleMarkets(true) } })));
      this.why.replaceChildren(
        h('p', { class: 'ui-rt__path' }, h('span', { text: tr('Comprar na {0}', [buy]) }), h('span', { attrs: { 'aria-hidden': 'true' }, text: '→' }), h('span', { text: tr('Vender na {0}', [sell]) })),
        h('dl', { class: 'ui-rt__sum' }, ...rows, line(tr('Líquido'), pct(route.net), ` is-total${tone(route.net)}`)),
        h('p', {
          class: 'ui-mk__hint',
          text:
            route.net < 0
              ? tr('Faltam {0} de diferença de preço para empatar.', [pct(-route.net).replace('+', '')])
              : tr('Antes do tempo de transferência e do tamanho do livro de ofertas.'),
        }),
        h('p', { class: 'ui-rt__note', text: tr('Conta com preços públicos e a taxa padrão de cada corretora. Não é recomendação de investimento.') }),
      );
    }

    this.prices.replaceChildren(
      h(
        'table',
        { class: 'ui-rt__table' },
        h('thead', {}, h('tr', {}, h('th', { text: tr('Corretora') }), h('th', { text: 'Bid', title: tr('Quanto pagam se você vender') }), h('th', { text: 'Ask', title: tr('Quanto custa se você comprar') }))),
        h(
          'tbody',
          {},
          ...prices.map((p) =>
            h(
              'tr',
              {},
              h(
                'td',
                {},
                h('button', { class: 'ui-link-btn', type: 'button', text: exchangeName(p.exchange), on: { click: () => this.ctx.select({ type: 'agent', id: `core:${p.exchange}:${pair}` }, { focus: true }) } }),
                p.side ? h('span', { class: 'ui-rt__side', text: p.side === 'buy' ? tr('compra') : tr('venda') }) : null,
              ),
              h('td', { class: p.side === 'sell' ? 'is-used' : '', text: price(p.bid) }),
              h('td', { class: p.side === 'buy' ? 'is-used' : '', text: price(p.ask) }),
            ),
          ),
        ),
      ),
    );
    return true;
  }
}
