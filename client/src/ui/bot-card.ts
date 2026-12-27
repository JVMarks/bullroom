// Bullroom: cartão do robô no painel lateral. Abas 5m/1h/24h, PL, acerto, trades, drawdown, limite usado e a
// comparação com só segurar BTC. Inspirado nos cartões de perfil do Capitol Trades (docs/referencias.md).
import type { AgentInfo } from '../../../shared/types';
import type { BotTrading, PnlTone } from '../../../shared/trading/types';
import { formatPnl, pnlTone } from '../../../shared/trading/rules';
import { changeOver, hodlPnl } from '../../../shared/trading/stats';
import { intlLocale, tr } from '../../../shared/i18n';
import { DealsBlock } from './deal-chart';
import { winRate } from './deals-model';
import { h, setHidden, setText } from './dom';
import { tradingRoleLabel } from './trading-labels';

export type BotWindow = '5m' | '1h' | '24h';
const WINDOWS: readonly BotWindow[] = ['5m', '1h', '24h'];
const WINDOW_MS: Record<BotWindow, number> = { '5m': 300_000, '1h': 3_600_000, '24h': 86_400_000 };
const TONE_COLOR: Record<PnlTone, string> = { gain: '#4ade80', loss: '#f87171', zero: '#a1a9b8' };

export interface BotCardModel {
  pnl: string;
  tone: PnlTone;
  change: string;
  /** O robô é mais novo que a janela: a variação é desde que ele começou. */
  sinceStart: boolean;
  changeTone: PnlTone;
  winRate: string;
  trades: string;
  drawdown: string;
  limitUsed: string;
  vsBtc: string;
  vsBtcTone: PnlTone;
}

/** Textos do cartão para a janela escolhida. Sem estatísticas (robô recém-criado), tudo zerado. Puro (testável). */
export function botCardModel(t: BotTrading, win: BotWindow, now: number, locale: string): BotCardModel {
  const s = t.stats;
  const change = s ? changeOver(s.series, WINDOW_MS[win], now) : 0;
  const hodl = s ? hodlPnl(t.capitalUsd ?? 0, s.btcStartUsd, s.btcNowUsd) : 0;
  const vs = Math.round((t.pnlUsd - hodl) * 100) / 100;
  const trades = s?.trades ?? 0;
  const pct = (n: number) => `${Math.round(n)}%`;
  // O limite olha o PL do dia; nos robôs do motor de paper, `pnlUsd` é o acumulado.
  const today = t.pnlTodayUsd ?? t.pnlUsd;
  // Robô do motor de paper: sem preço de BTC, não há o que comparar.
  const noBtc = !!t.simulated && !(s?.btcStartUsd && s.btcStartUsd > 0);
  return {
    pnl: formatPnl(t.pnlUsd, locale),
    tone: pnlTone(t.pnlUsd),
    change: formatPnl(change, locale),
    changeTone: pnlTone(change),
    sinceStart: !s?.series.length || s.series[0].at > now - WINDOW_MS[win],
    winRate: winRate(s?.wins ?? 0, trades, (w, n) => tr('{0} de {1}', [w, n])) ?? '—',
    trades: String(trades),
    // zero sem sinal: "+$0,00" de queda não quer dizer nada
    drawdown: s?.maxDrawdownUsd ? formatPnl(-s.maxDrawdownUsd, locale) : formatPnl(0, locale).replace('+', ''),
    limitUsed: pct(today < 0 && t.dailyLossLimitUsd > 0 ? Math.min(100, (-today / t.dailyLossLimitUsd) * 100) : 0),
    vsBtc: noBtc ? '—' : formatPnl(vs, locale),
    vsBtcTone: noBtc ? 'zero' : pnlTone(vs),
  };
}

export class BotCard {
  readonly el: HTMLElement;
  /** Janela escolhida (só em memória). */
  private win: BotWindow = '1h';
  private tabs = new Map<BotWindow, HTMLButtonElement>();
  private where: HTMLElement;
  private pnl: HTMLElement;
  private change: HTMLElement;
  private values = new Map<keyof BotCardModel, HTMLElement>();
  private deals = new DealsBlock();
  private last: AgentInfo | null = null;
  private lastNow = 0;

  constructor() {
    const tabRow = h('div', { class: 'ui-bot__tabs', role: 'tablist', attrs: { 'aria-label': tr('Período') } });
    for (const w of WINDOWS) {
      const b = h('button', { class: 'ui-bot__tab', type: 'button', role: 'tab', text: w, on: { click: () => this.select(w) } });
      this.tabs.set(w, b);
      tabRow.append(b);
    }
    this.where = h('p', { class: 'ui-bot__where' });
    this.pnl = h('span', { class: 'ui-bot__pnl' });
    this.change = h('span', { class: 'ui-bot__change' });
    const grid = h('dl', { class: 'ui-bot__grid' });
    const rows: Array<[keyof BotCardModel, string]> = [
      ['winRate', tr('Acerto')],
      ['trades', tr('Operações fechadas')],
      ['drawdown', tr('Maior queda')],
      ['limitUsed', tr('Limite de perda usado')],
      ['vsBtc', tr('Contra só segurar BTC')],
    ];
    for (const [key, label] of rows) {
      const dd = h('dd');
      this.values.set(key, dd);
      grid.append(h('dt', { text: label }), dd);
    }
    this.el = h(
      'section',
      { class: 'ui-sec ui-bot', hidden: true },
      h('div', { class: 'ui-sec__head' }, h('h3', { class: 'ui-sec__title', text: tr('Resultado') }), tabRow),
      this.where,
      h('div', { class: 'ui-bot__hero' }, this.pnl, this.change),
      this.deals.el,
      grid,
      h('p', { class: 'ui-bot__note', text: tr('Dados simulados. Não é recomendação de investimento.') }),
    );
  }

  render(a: AgentInfo, now: number): void {
    if (this.last?.id !== a.id) this.deals.reset();
    this.last = a;
    this.lastNow = now;
    const t = a.trading;
    setHidden(this.el, !t);
    if (!t) return;
    const m = botCardModel(t, this.win, now, intlLocale());
    const pos = tradingRoleLabel(a) ?? '';
    setText(this.where, `${t.exchange} · ${t.pair} · ${t.strategy} · ${pos}`);
    setText(this.pnl, m.pnl);
    this.pnl.style.color = TONE_COLOR[m.tone];
    setText(this.change, m.sinceStart ? tr('{0} desde que começou', [m.change]) : tr('{0} em {1}', [m.change, this.win]));
    this.change.style.color = TONE_COLOR[m.changeTone];
    this.deals.render(t, WINDOW_MS[this.win], now);
    for (const [key, el] of this.values) setText(el, m[key] as string);
    this.values.get('vsBtc')!.style.color = TONE_COLOR[m.vsBtcTone];
    for (const [w, b] of this.tabs) {
      b.classList.toggle('is-on', w === this.win);
      b.setAttribute('aria-selected', String(w === this.win));
    }
  }

  private select(w: BotWindow): void {
    this.win = w;
    if (this.last) this.render(this.last, this.lastNow);
  }
}
