// Bullroom: cartão da corretora ao vivo. A distância para a média da sala, os dois preços, a taxa, a idade da leitura e a
// mesma corretora nas outras salas. Só leitura: nada aqui envia ordem.
import type { AgentInfo } from '../../../shared/types';
import type { CoreState } from '../../../shared/core/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { formatValue, priceDigits, valueTone } from '../../../shared/trading/rules';
import type { PnlTone } from '../../../shared/trading/types';
import type { UiContext } from './context';
import { h, setHidden } from './dom';
import { relativeTime } from './format';

const TONE_COLOR: Record<PnlTone, string> = { gain: '#4ade80', loss: '#f87171', zero: '#a1a9b8' };

export interface ExchangeModel {
  exchange: string;
  pair: string;
  bid: number;
  ask: number;
  /** Distância entre compra e venda na própria corretora, em pontos-base. */
  ownBp: number;
  feePct: number;
  at: number;
  inverted: boolean;
  role: 'buy' | 'sell' | null;
  others: string[];
}

/** `core:<corretora>:<PAR>` → a cotação dela; null para quem não é corretora ou saiu da leitura. Puro. */
export function exchangeModel(agentId: string, state: CoreState | null | undefined): ExchangeModel | null {
  const [, exchange, pair] = /^core:([^:]+):([^:]+)$/.exec(agentId) ?? [];
  const p = state?.pairs.find((x) => x.pair === pair);
  const q = p?.quotes.find((x) => x.exchange === exchange);
  if (!p || !q) return null;
  return {
    exchange,
    pair,
    bid: q.bid,
    ask: q.ask,
    ownBp: ((q.ask - q.bid) / ((q.ask + q.bid) / 2)) * 10_000,
    feePct: q.takerFee * 100,
    at: q.at,
    inverted: q.inverted,
    role: p.best?.buyOn === exchange ? 'buy' : p.best?.sellOn === exchange ? 'sell' : null,
    others: state!.pairs.filter((x) => x.pair !== pair && x.quotes.some((y) => y.exchange === exchange)).map((x) => x.pair),
  };
}

export class ExchangeCard {
  readonly el: HTMLElement;
  private sig = '';

  constructor(private ctx: UiContext) {
    this.el = h('section', { class: 'ui-sec ui-bot ui-xc', hidden: true });
  }

  render(a: AgentInfo, now: number): void {
    const m = a.badge && !a.wallet && !a.trading ? exchangeModel(a.id, this.ctx.store.coreState) : null;
    setHidden(this.el, !m);
    if (!m || !a.badge) return;
    const locale = intlLocale();
    const others = m.others.map((pair) => ({ pair, badge: this.ctx.agent(`core:${m.exchange}:${pair}`)?.badge }));
    const age = relativeTime(m.at, now);
    const sig = JSON.stringify([m, a.badge, others, age]);
    if (sig === this.sig) return;
    // o foco do teclado sobrevive à troca dos números
    const focused = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.pair : undefined;
    this.sig = sig;
    const digits = priceDigits(m.ask);
    const price = (n: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
    const num = (n: number, d: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
    const tone = valueTone(a.badge.value, a.badge.unit);
    const hero = h('span', { class: 'ui-bot__pnl', text: formatValue(a.badge.value, a.badge.unit, locale) });
    hero.style.color = TONE_COLOR[tone];
    const row = (label: string, value: string) => [h('dt', { text: label }), h('dd', { text: value })];
    this.el.replaceChildren(
      h('div', { class: 'ui-bot__hero' }, hero, h('span', { class: 'ui-xc__vs', text: tone === 'gain' ? tr('mais cara que a média da sala') : tone === 'loss' ? tr('mais barata que a média da sala') : tr('na média da sala') })),
      h(
        'dl',
        { class: 'ui-bot__grid' },
        ...row(tr('Paga (bid)'), price(m.bid)),
        ...row(tr('Cobra (ask)'), price(m.ask)),
        ...row(tr('Diferença entre os dois'), `${num(m.ownBp, 1)} bp`),
        ...row(tr('Taxa padrão por operação'), `${num(m.feePct, 2)}%`),
        ...row(tr('Na melhor rota da sala'), m.role === 'buy' ? tr('é onde se compra') : m.role === 'sell' ? tr('é onde se vende') : tr('fora dela')),
        ...row(tr('Preço lido'), age),
      ),
      ...(m.inverted ? [h('p', { class: 'ui-mk__hint', text: tr('Esta corretora lista o par ao contrário; o preço já está convertido.') })] : []),
      ...(others.length
        ? [
            h('h3', { class: 'ui-sec__title ui-xc__more', text: tr('Nas outras salas') }),
            h(
              'ul',
              { class: 'ui-xc__list' },
              ...others.map((o) => {
                const v = h('b', { text: o.badge ? formatValue(o.badge.value, o.badge.unit, locale) : '—' });
                if (o.badge) v.style.color = TONE_COLOR[valueTone(o.badge.value, o.badge.unit)];
                const b = h('button', { class: 'ui-link-btn', type: 'button', text: o.pair, on: { click: () => this.ctx.select({ type: 'agent', id: `core:${m.exchange}:${o.pair}` }, { focus: true }) } });
                b.dataset.pair = o.pair;
                return h('li', {}, b, v);
              }),
            ),
          ]
        : []),
      h('p', { class: 'ui-bot__note', text: tr('Preço público, só leitura. Não é recomendação de investimento.') }),
    );
    if (focused) this.el.querySelector<HTMLElement>(`[data-pair="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
}
