// Bullroom: gráfico do PL com cada operação fechada marcada (▲ ganho, ▼ perda) e a lista delas, no cartão do robô.
// Passar o mouse lê o ponto; o teclado e o leitor de tela têm a lista logo abaixo com os mesmos números.
import type { BotTrading, PnlTone } from '../../../shared/trading/types';
import { formatPnl, pnlTone } from '../../../shared/trading/rules';
import { intlLocale, tr } from '../../../shared/i18n';
import { dealChart, type DealChart } from './deals-model';
import { h, setHidden, setText } from './dom';
import { formatClock, formatDuration } from './format';

const SVG = 'http://www.w3.org/2000/svg';
const W = 336;
const H = 96;
const LIST = 6;
const COLOR: Record<PnlTone, string> = { gain: '#4ade80', loss: '#f87171', zero: '#a1a9b8' };

const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

const money = (n: number) => formatPnl(n, intlLocale());
const sideText = (side: 'long' | 'short' | undefined) => (side === 'long' ? tr('comprado') : side === 'short' ? tr('vendido') : tr('compra e venda'));

export class DealsBlock {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private figure: HTMLElement;
  private read: HTMLElement;
  private openLine: HTMLElement;
  private head: HTMLElement;
  private count: HTMLElement;
  private list: HTMLElement;
  private empty: HTMLElement;
  private more: HTMLButtonElement;
  private all = false;
  private chart: DealChart | null = null;
  /** Onde o ponteiro está (em unidades do desenho); null = fora do gráfico. */
  private pointerX: number | null = null;
  private hover: { line: SVGElement; dot: SVGElement } | null = null;
  private sig = '';
  private listSig = '';
  private last: [BotTrading, number, number] | null = null;

  constructor() {
    this.svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ui-deals__svg', role: 'img' }) as SVGSVGElement;
    this.svg.addEventListener('pointermove', (e) => this.onMove(e));
    this.svg.addEventListener('pointerleave', () => this.onLeave());
    this.read = h('figcaption', { class: 'ui-deals__read' });
    this.figure = h('figure', { class: 'ui-deals__fig' }, this.svg, this.read);
    this.openLine = h('p', { class: 'ui-deals__open' });
    this.count = h('span', { class: 'ui-deals__count' });
    this.head = h('div', { class: 'ui-deals__head' }, h('h4', { text: tr('Operações fechadas') }), this.count);
    this.list = h('ol', { class: 'ui-deals__list' });
    this.empty = h('p', { class: 'ui-mk__hint', text: tr('Nenhuma operação fechada ainda. O resultado de cada uma aparece aqui, ganho ou perda.') });
    this.more = h('button', { class: 'ui-link-btn ui-deals__more', type: 'button', on: { click: () => this.toggle() } });
    this.el = h('div', { class: 'ui-deals' }, this.figure, this.openLine, this.head, this.list, this.empty, this.more);
  }

  /** Outro robô: a lista volta a ficar curta. */
  reset(): void {
    this.all = false;
  }

  render(t: BotTrading, windowMs: number, now: number): void {
    this.last = [t, windowMs, now];
    const s = t.stats;
    const c = dealChart(s, windowMs, now, W, H);
    this.chart = c;
    setHidden(this.figure, !c);
    if (c) {
      const sig = JSON.stringify([c.path, c.zeroY, c.marks.length]);
      if (sig !== this.sig) {
        this.sig = sig;
        this.draw(c);
      }
      if (!this.hover) this.caption(c);
    }

    const open = s?.open;
    setHidden(this.openLine, !open);
    if (open) {
      const pnl = t.pnlUsd - open.pnlUsd;
      const b = h('b', { text: money(pnl) });
      b.style.color = COLOR[pnlTone(pnl)];
      const text = tr('Aberta agora: {0} há {1}', [sideText(t.position === 'flat' ? undefined : t.position), formatDuration(now - open.at)]);
      this.openLine.replaceChildren(`${text} · `, b);
    }

    const deals = s?.deals ?? [];
    const wins = deals.filter((d) => pnlTone(d.pnlUsd) === 'gain').length;
    const losses = deals.filter((d) => pnlTone(d.pnlUsd) === 'loss').length;
    const tally = tr('{0} com ganho · {1} com perda', [wins, losses]);
    // o robô guarda só as mais recentes: quando fechou mais que isso, a contagem diz de quantas é
    setText(this.count, !deals.length ? '' : (s?.trades ?? 0) > deals.length ? tr('últimas {0}: {1}', [deals.length, tally]) : tally);
    setHidden(this.empty, deals.length > 0);
    setHidden(this.list, !deals.length);
    setHidden(this.more, deals.length <= LIST);
    setText(this.more, this.all ? tr('Mostrar menos') : tr('Mostrar as últimas {0}', [deals.length]));
    const shown = deals.slice(this.all ? 0 : -LIST).reverse();
    const listSig = shown.map((d) => `${d.at}:${d.pnlUsd}`).join('|');
    if (listSig === this.listSig) return;
    this.listSig = listSig;
    this.list.replaceChildren(
      ...shown.map((d) => {
        const v = h('b', { text: money(d.pnlUsd) });
        v.style.color = COLOR[pnlTone(d.pnlUsd)];
        const took = d.at > d.openedAt ? formatDuration(d.at - d.openedAt) : '';
        return h('li', {}, h('time', { text: formatClock(d.at) }), h('span', { text: [sideText(d.side), took, d.ejected ? tr('limite de perda') : ''].filter(Boolean).join(' · ') }), v);
      }),
    );
  }

  private toggle(): void {
    this.all = !this.all;
    if (this.last) this.render(...this.last);
  }

  private caption(c: DealChart): void {
    setText(this.read, `${formatClock(c.from)} → ${tr('agora')} · ${tr('▲ ganho')} · ${tr('▼ perda')}`);
    this.read.classList.remove('is-reading');
  }

  private draw(c: DealChart): void {
    this.hover = null;
    const kids: SVGElement[] = [el('line', { x1: 0, x2: W, y1: c.zeroY, y2: c.zeroY, class: 'ui-deals__zero' }), el('path', { d: c.path, class: 'ui-deals__line' })];
    for (const m of c.marks) {
      const tone = pnlTone(m.deal.pnlUsd);
      const up = tone !== 'loss';
      const d = tone === 'zero' ? 'M-4 0L0-4L4 0L0 4Z' : up ? 'M-4.5 3.5L0-4.5L4.5 3.5Z' : 'M-4.5-3.5L0 4.5L4.5-3.5Z';
      kids.push(el('path', { d, transform: `translate(${m.x} ${m.y})`, fill: COLOR[tone], class: 'ui-deals__mark' }));
    }
    const label = (v: number, y: number) => {
      const t = el('text', { x: W - 2, y, 'text-anchor': 'end', class: 'ui-deals__axis' });
      t.textContent = money(v);
      return t;
    };
    if (c.max > 0) kids.push(label(c.max, 9));
    if (c.min < 0) kids.push(label(c.min, H - 2));
    this.svg.replaceChildren(...kids);
    // dado novo com o ponteiro em cima: a leitura continua, no gráfico novo
    if (this.pointerX !== null) this.readAt(this.pointerX);
    this.svg.setAttribute('aria-label', tr('PL do robô no período, de {0} a {1}, com {2} operações fechadas', [money(c.min), money(c.max), c.marks.length]));
  }

  private onMove(e: PointerEvent): void {
    const box = this.svg.getBoundingClientRect();
    this.pointerX = ((e.clientX - box.left) / box.width) * W;
    this.readAt(this.pointerX);
  }

  private readAt(x: number): void {
    const c = this.chart;
    if (!c) return;
    // perto de uma marca, lê a operação; fora dela, o PL naquele instante
    const mark = c.marks.reduce<(typeof c.marks)[number] | null>((a, m) => (Math.abs(m.x - x) <= 8 && (!a || Math.abs(m.x - x) < Math.abs(a.x - x)) ? m : a), null);
    const p = c.points.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
    const at = mark ?? p;
    if (!this.hover) {
      this.hover = { line: el('line', { y1: 0, y2: H, class: 'ui-deals__cross' }), dot: el('circle', { r: 3, class: 'ui-deals__dot' }) };
    }
    if (!this.hover.line.isConnected) this.svg.append(this.hover.line, this.hover.dot);
    for (const k of ['x1', 'x2']) this.hover.line.setAttribute(k, String(at.x));
    this.hover.dot.setAttribute('cx', String(at.x));
    this.hover.dot.setAttribute('cy', String(at.y));
    this.read.classList.add('is-reading');
    setText(this.read, mark ? tr('{0} · operação fechada com {1}', [formatClock(mark.deal.at), money(mark.deal.pnlUsd)]) : tr('{0} · PL {1}', [formatClock(p.at), money(p.pnlUsd)]));
  }

  private onLeave(): void {
    this.pointerX = null;
    this.hover?.line.remove();
    this.hover?.dot.remove();
    this.hover = null;
    if (this.chart) this.caption(this.chart);
  }
}
