// Bullroom: painel vazio que leva ao lugar onde se resolve, em vez de só dizer o nome dele.
import type { UiContext } from './context';
import { h } from './dom';

export function emptyAction(text: string, label: string, run: () => void): HTMLElement[] {
  return [h('p', { class: 'ui-mk__status', text }), h('button', { class: 'ui-btn ui-btn--sm ui-empty__btn', type: 'button', text: label, on: { click: run } })];
}

/** Abre "Mercados" já na seção pedida (o painel carrega o config antes de desenhar: espera até 3 s por ela). */
export function openMarketsAt(ctx: UiContext, section: 'wallets' | 'agenda'): void {
  ctx.toggleMarkets(true);
  let tries = 60;
  const go = () => {
    const el = document.querySelector<HTMLElement>(`[data-mk="${section}"]`);
    if (el && el.offsetParent) return el.scrollIntoView({ block: 'start' });
    if (tries-- > 0) setTimeout(go, 50);
  };
  go();
}
