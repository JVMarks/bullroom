// Bullroom: cartão da primeira visita. Três linhas, com as mesmas peças que aparecem na sala, e some para sempre no
// "Entendi" (ou ao abrir um painel). Só nos modos de trading. A Ajuda (?) continua com a explicação completa.
import { intlLocale, tr } from '../../../shared/i18n';
import { formatValue } from '../../../shared/trading/rules';
import type { UiComponent, UiContext } from './context';
import { h, setHidden } from './dom';
import { tradingOffice } from './model';
import { PALETTE_KEYS } from './palette';

export class Welcome implements UiComponent {
  readonly el: HTMLElement;
  private rows: HTMLElement;
  private mode = '';
  /** `?intro=0`: sem o cartão (gravações e capturas de tela). */
  private readonly off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('intro') === '0';

  constructor(
    private ctx: UiContext,
    openPalette: () => void,
  ) {
    this.rows = h('ul', { class: 'ui-welcome__rows' });
    this.el = h(
      'section',
      { class: 'ui-panel ui-welcome', hidden: true, attrs: { 'aria-labelledby': 'ui-welcome-title' } },
      h('h2', { text: tr('Como ler a sala'), attrs: { id: 'ui-welcome-title' } }),
      this.rows,
      h(
        'div',
        { class: 'ui-welcome__foot' },
        h('button', { class: 'ui-btn ui-btn--primary', type: 'button', text: tr('Entendi'), on: { click: () => this.dismiss() } }),
        h(
          'button',
          {
            class: 'ui-link-btn',
            type: 'button',
            on: {
              click: () => {
                this.dismiss();
                openPalette();
              },
            },
          },
          tr('Abrir a busca'),
          h('kbd', { class: 'ui-kbd', text: PALETTE_KEYS }),
        ),
      ),
    );
  }

  private dismiss(): void {
    this.ctx.updatePrefs({ welcomeSeen: true });
  }

  render(): void {
    const snap = this.ctx.store.snapshot;
    const show = !this.off && !this.ctx.prefs.welcomeSeen && tradingOffice(snap) && !this.ctx.root.classList.contains('has-drawer');
    setHidden(this.el, !show);
    if (!show) return;
    const mode = this.ctx.store.core ? 'live' : 'sim';
    if (mode === this.mode) return;
    this.mode = mode;
    const row = (sample: HTMLElement[], text: string) => h('li', {}, h('span', { class: 'ui-welcome__sample', attrs: { 'aria-hidden': 'true' } }, ...sample), h('span', { text }));
    const val = (v: number, unit?: 'pct' | 'bp') => formatValue(v, unit, intlLocale());
    const chip = (text: string, tone: string) => h('span', { class: `ui-welcome__chip is-${tone}`, text });
    this.rows.replaceChildren(
      ...(mode === 'live'
        ? [
            row([chip(val(1.3, 'bp'), 'gain'), chip(val(-0.8, 'bp'), 'loss')], tr('Quanto a corretora está acima ou abaixo do preço médio. As mesas mais acesas são as pontas: a mais barata e a mais cara.')),
            row([chip(val(-0.19, 'pct'), 'loss')], tr('Na placa da sala: o melhor spread, já sem as taxas.')),
            row([chip('LIVE', 'gain')], tr('Dados públicos, só leitura. Nenhuma ordem sai daqui sem você ligar o modo real.')),
          ]
        : [
            row([chip(val(0.12), 'gain'), chip(val(-0.05), 'loss')], tr('Sobre a cabeça: o resultado de cada robô hoje.')),
            row([h('span', { class: 'ui-status-dot is-working' }), h('span', { class: 'ui-status-dot is-idle' })], tr('Mesa acesa: posição aberta. Na penumbra ou andando, o robô espera a próxima entrada.')),
            row([chip('SIMULATED', 'sim')], tr('Tudo aqui é simulado: nenhuma corretora, chave ou dinheiro real.')),
          ]),
    );
  }
}
