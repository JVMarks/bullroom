// Bullroom: carteira dos robôs na barra do topo (PL total, robôs, em operação, mini-gráfico e o selo SIMULATED).
// Toma o lugar dos contadores de agentes quando o snapshot traz `portfolio`.
import type { LiveBrief } from '../../../shared/core/types';
import { dataBadge } from './live-model';
import type { PortfolioInfo } from '../../../shared/trading/types';
import { formatValue, pnlTone } from '../../../shared/trading/rules';
import { intlLocale, tr } from '../../../shared/i18n';
import { h, setHidden, setText, setTitle } from './dom';
import { formatClock } from './format';

const SPARK_W = 84;
const SPARK_H = 22;
const TONE_COLOR = { gain: '#4ade80', loss: '#f87171', zero: '#a1a9b8' } as const;

/** "+$33,96 · 54 robôs · 25 em operação". Puro (testável). */
export function portfolioLine(p: PortfolioInfo, locale: string): string {
  const total = formatValue(p.totalPnlUsd, p.unit, locale);
  // ao vivo (núcleo do OpenSpread): melhor spread líquido entre as salas e corretoras online
  if (p.unit === 'pct') {
    // com a lista de fontes: "4/5 corretoras ao vivo" (quantas respondem de quantas foram pedidas)
    if (p.sources?.length) return tr('{0} · melhor spread líquido · {1}/{2} corretoras ao vivo', [total, p.sources.filter((s) => s.ok).length, p.sources.length]);
    return tr('{0} · melhor spread líquido · {1}', [total, p.bots === 1 ? tr('1 corretora') : tr('{0} corretoras', [p.bots])]);
  }
  const bots = p.bots === 1 ? tr('1 robô') : tr('{0} robôs', [p.bots]);
  return tr('{0} · {1} · {2} em operação', [total, bots, p.trading]);
}

/** "paper +$0,98": sempre em dólar e separado do spread real. Puro (testável). */
export function paperLine(paper: NonNullable<PortfolioInfo['paper']>, locale: string): string {
  return tr('paper {0}', [formatValue(paper.pnlUsd, 'usd', locale)]);
}

/** Corretoras que não estão respondendo, para a dica do topo ("Fora agora: Kraken (timeout)"); vazio = todas ok. Puro. */
export function sourcesDown(p: PortfolioInfo): string {
  const down = (p.sources ?? []).filter((s) => !s.ok);
  return down.length ? tr('Fora agora: {0}', [down.map((s) => (s.error ? `${s.name} (${s.error})` : s.name)).join('; ')]) : '';
}

/** O saque está no número? Todas as salas, só algumas ou nenhuma (com o tamanho da operação usado). Puro (testável). */
export function transferNote(p: PortfolioInfo, locale: string): string {
  const t = p.transfer;
  if (!t || t.total === 0) return '';
  const size = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(t.sizeUsd);
  if (t.included === t.total) return tr('Com o saque incluído (operação de US$ {0}).', [size]);
  if (t.included > 0) return tr('Saque incluído em {0} de {1} salas (operação de US$ {2}); nas outras, sem custo de transferência.', [t.included, t.total, size]);
  return tr('Sem custo de transferência: informe as taxas de saque em Mercados.');
}

/** Pontos do mini-gráfico numa caixa w×h (y para baixo); `up` = o último ponto é ≥ 0. Puro (testável). */
export function sparkPoints(series: PortfolioInfo['series'], w: number, h: number): { points: Array<{ x: number; y: number }>; up: boolean } {
  if (series.length === 0) return { points: [], up: true };
  const values = series.map((p) => p.pnlUsd);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const step = series.length > 1 ? w / (series.length - 1) : 0;
  const points = values.map((v, i) => ({ x: Math.round(i * step * 100) / 100, y: Math.round(((max - v) / span) * h * 100) / 100 }));
  return { points, up: values[values.length - 1] >= 0 };
}

export class PortfolioBar {
  readonly el: HTMLElement;
  private total: HTMLElement;
  private rest: HTMLElement;
  private canvas: HTMLCanvasElement;
  private badge: HTMLElement;
  private paper: HTMLElement;
  private paperValue: HTMLElement;
  private readonly clickable: boolean;
  /** Último estado desenhado no mini-gráfico (princípio da calma: só redesenha quando muda). */
  private drawn = '';

  /** `onBadge`: clique no selo SIMULATED / LIVE abre o painel "Mercados". */
  /** `onTotal`: clique no número do topo abre o painel "Spreads" (janelas de 5 min, 1 h e 24 h). */
  constructor(onBadge?: () => void, onTotal?: () => void, onPaper?: () => void) {
    this.clickable = !!onBadge;
    this.paperValue = h('span', { class: 'ui-paper__value' });
    this.paper = h('button', { class: 'ui-paper', type: 'button', hidden: true, title: tr('Resultado simulado dos robôs. Não soma com o spread real. Clique para abrir o painel Robôs.'), on: onPaper ? { click: onPaper } : {} }, this.paperValue, h('span', { class: 'ui-portfolio__sim ui-paper__sim', text: 'SIMULATED' }));
    this.total = onTotal
      ? h('button', { class: 'ui-portfolio__total', type: 'button', title: tr('Ver o spread de cada sala em 5 min, 1 h e 24 h'), on: { click: onTotal } })
      : h('span', { class: 'ui-portfolio__total' });
    this.rest = h('span', { class: 'ui-portfolio__rest' });
    this.canvas = h('canvas', { class: 'ui-portfolio__spark', attrs: { width: String(SPARK_W * 2), height: String(SPARK_H * 2), 'aria-hidden': 'true' } });
    this.badge = onBadge ? h('button', { class: 'ui-portfolio__sim', type: 'button', on: { click: onBadge } }) : h('span', { class: 'ui-portfolio__sim' });
    this.el = h('div', { class: 'ui-portfolio', role: 'status', attrs: { 'aria-live': 'polite' }, hidden: true }, this.total, this.rest, this.canvas, this.badge, this.paper);
  }

  /** `staleAt`: hora da última leitura quando o núcleo parou de responder (nada aqui é "agora"). */
  render(p: PortfolioInfo | undefined, live?: LiveBrief, staleAt?: number): void {
    setHidden(this.el, !p);
    if (!p) return;
    const locale = intlLocale();
    const [total, ...rest] = portfolioLine(p, locale).split(' · ');
    setText(this.total, total);
    this.total.style.color = TONE_COLOR[pnlTone(p.totalPnlUsd)];
    const stale = staleAt !== undefined;
    setText(this.rest, stale ? tr('leitura das {0}', [formatClock(staleAt)]) : rest.join(' · '));
    setText(this.badge, dataBadge(!!p.simulated, live, stale));
    this.badge.classList.toggle('is-live', !p.simulated && !stale);
    this.badge.classList.toggle('is-stale', stale);
    this.el.classList.toggle('is-stale', stale);
    const about = p.simulated ? tr('Dados simulados: nenhuma corretora, chave ou dinheiro real') : tr('Dados públicos ao vivo, só leitura: nenhuma chave, nenhuma ordem');
    setTitle(this.badge, this.clickable ? tr('{0}. Clique para ver corretoras e pares.', [about]) : about);
    setTitle(
      this.el,
      p.unit === 'pct'
        ? [p.transfer ? tr('{0}. Spread líquido já sem as taxas de compra e venda.', [portfolioLine(p, locale)]) : tr('{0}. Spread líquido já sem as taxas de compra e venda; sem custo de transferência entre corretoras.', [portfolioLine(p, locale)]), transferNote(p, locale), sourcesDown(p)].filter(Boolean).join('\n')
        : tr('Carteira: {0}. Ejetados hoje: {1}.', [portfolioLine(p, locale), p.ejected]),
    );
    this.drawSpark(p.series);
    setHidden(this.paper, !p.paper);
    if (p.paper) {
      setText(this.paperValue, paperLine(p.paper, locale));
      this.paperValue.style.color = TONE_COLOR[pnlTone(p.paper.pnlUsd)];
    }
  }

  private drawSpark(series: PortfolioInfo['series']): void {
    const last = series[series.length - 1];
    const key = `${series.length}:${last?.at}:${last?.pnlUsd}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, SPARK_W, SPARK_H);
    const { points, up } = sparkPoints(series, SPARK_W, SPARK_H - 2);
    if (points.length < 2) return;
    ctx.strokeStyle = up ? TONE_COLOR.gain : TONE_COLOR.loss;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y + 1) : ctx.moveTo(pt.x, pt.y + 1)));
    ctx.stroke();
  }
}
