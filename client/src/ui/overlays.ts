// Camadas de estado: splash de carregamento, escritório vazio e aviso de conexão perdida.
import { assetUrl } from '../paths';
import type { UiComponent, UiContext } from './context';
import { copyText, h, prefersReducedMotion, setHidden, setText } from './dom';
import { formatClock } from './format';
import { FALLBACK_MARK } from './icons';
import { emptyOfficeHint } from './provider';
import { wordmark } from './widgets';
import { tr } from '../../../shared/i18n';

/** Depois de quanto tempo sem conexão o aviso aparece. */
const DISCONNECTED_BANNER_MS = 8_000;

/** Texto da tela de carregamento. Com o núcleo do OpenSpread (?source=core), diz como ligá-lo. Puro (testável). */
export function splashText(connection: string, waitedMs: number, core: boolean): string {
  if (core && (connection === 'closed' || waitedMs > DISCONNECTED_BANNER_MS)) return tr('O OpenSpread não está rodando neste computador. A sala abre sozinha quando ele responder.');
  if (waitedMs > DISCONNECTED_BANNER_MS) return tr('O servidor do Habblaud não responde. Confira se ele está rodando (npm run dev ou npm start); seguimos tentando.');
  if (connection === 'closed') return tr('Não foi possível conectar ao servidor do Habblaud. Tentando de novo…');
  return tr('Conectando ao escritório…');
}

function brandMark(size: number): HTMLElement {
  const mark = h('span', { class: 'ui-brand__mark' });
  const img = h('img', { attrs: { src: assetUrl('/assets/brand/logo-mark@4x.png'), alt: '', width: size, height: size, draggable: 'false' } });
  img.addEventListener('error', () => {
    mark.innerHTML = FALLBACK_MARK;
  });
  mark.append(img);
  return mark;
}

/** Ao vivo sem o núcleo: o que fazer agora, em vez de uma barra de carregamento sem fim. */
function coreHelp(): HTMLElement {
  const CMD = 'npm start';
  const copy = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Copiar') });
  copy.addEventListener('click', async () => {
    setText(copy, (await copyText(CMD)) ? tr('Copiado!') : tr('Não foi possível copiar'));
    setTimeout(() => setText(copy, tr('Copiar')), 1_600);
  });
  const p = new URLSearchParams(location.search);
  p.delete('source');
  p.set('mock', 'trading');
  return h(
    'div',
    { class: 'ui-splash__help', hidden: true },
    h('p', { text: tr('Já instalou? Abra um terminal na pasta core do OpenSpread e rode:') }),
    h('div', { class: 'ui-splash__cmd' }, h('code', { text: CMD }), copy),
    h(
      'div',
      { class: 'ui-splash__links' },
      h('a', { class: 'ui-btn ui-btn--primary', text: tr('Ver a sala simulada'), attrs: { href: `?${p}` } }),
      h('a', { class: 'ui-link-btn', text: tr('Primeira vez: como instalar'), attrs: { href: 'https://github.com/JVMarks/OpenSpread#run-it', target: '_blank', rel: 'noopener noreferrer' } }),
    ),
  );
}

export class Splash implements UiComponent {
  readonly el: HTMLElement;
  private text: HTMLElement;
  private help: HTMLElement;
  private done = false;
  private readonly startedAt = performance.now();
  private tick: ReturnType<typeof setTimeout> | null = null;

  constructor(private ctx: UiContext) {
    this.text = h('p', { class: 'ui-splash__text', text: tr('Conectando ao escritório…') });
    this.help = coreHelp();
    this.el = h(
      'div',
      { class: 'ui-splash', role: 'status', attrs: { 'aria-live': 'polite' } },
      h('div', { class: 'ui-splash__inner' }, brandMark(64), wordmark('ui-splash__name'), this.text, h('span', { class: 'ui-splash__bar' }), this.help),
    );
  }

  render(): void {
    if (this.done) return;
    const { store } = this.ctx;
    if (store.snapshot) {
      this.done = true;
      this.el.classList.add('is-hidden');
      const remove = () => this.el.remove();
      if (prefersReducedMotion()) remove();
      else setTimeout(remove, 600);
      return;
    }
    const waited = performance.now() - this.startedAt;
    // cada nova tentativa volta a "conectando" por um instante: depois da primeira falha a ajuda fica
    const failed = store.core && store.connection !== 'open' && (store.coreFailed || waited > DISCONNECTED_BANNER_MS);
    setText(this.text, splashText(failed ? 'closed' : store.connection, waited, store.core));
    setHidden(this.help, !failed);
    // Reavalia o texto mesmo sem eventos novos.
    this.tick ??= setTimeout(() => {
      this.tick = null;
      this.ctx.invalidate();
    }, 1_000);
  }
}

/** Conectado e sem nenhuma sessão: o cartão "escritório vazio" aparece (e os painéis não repetem o aviso). */
export function officeIsEmpty(ctx: UiContext): boolean {
  const { store } = ctx;
  const snap = store.snapshot;
  const connected = store.connection === 'open' || store.connection === 'mock';
  // No timelapse, um momento sem ninguém não é "abra o Claude Code (ou o Codex)".
  return connected && !store.replaying && !!snap && snap.agents.length === 0 && snap.rooms.length === 0;
}

export class EmptyState implements UiComponent {
  readonly el: HTMLElement;
  private hint: HTMLElement;
  private demoBtn: HTMLButtonElement;
  private busy = false;

  constructor(private ctx: UiContext) {
    const art = h('div', { class: 'ui-empty__art', attrs: { 'aria-hidden': 'true' } });
    const img = h('img', { attrs: { src: assetUrl('/assets/illustrations/empty-office.png'), alt: '', draggable: 'false' } });
    img.addEventListener('error', () => {
      img.remove();
      art.classList.add('is-css');
      // Ilustração em CSS: mesa vazia, monitor apagado, planta e luminária.
      art.append(
        h('span', { class: 'ui-empty__lamp' }),
        h('span', { class: 'ui-empty__monitor' }),
        h('span', { class: 'ui-empty__desk' }),
        h('span', { class: 'ui-empty__chair' }),
        h('span', { class: 'ui-empty__plant' }),
      );
    });
    art.append(img);
    this.hint = h('p', { class: 'ui-empty__text' });
    this.demoBtn = h('button', { class: 'ui-btn ui-btn--primary', type: 'button', text: tr('Ver demonstração'), on: { click: () => void this.startDemo() } });
    this.el = h(
      'section',
      { class: 'ui-empty', hidden: true, attrs: { 'aria-labelledby': 'ui-empty-title' } },
      art,
      h('h2', { class: 'ui-empty__title', text: tr('O escritório está vazio'), attrs: { id: 'ui-empty-title' } }),
      this.hint,
      this.demoBtn,
    );
  }

  render(): void {
    const { store } = this.ctx;
    const snap = store.snapshot;
    const show = officeIsEmpty(this.ctx);
    setHidden(this.el, !show);
    if (!show || !snap) return;
    setText(this.hint, emptyOfficeHint(snap.accounts));
    this.demoBtn.disabled = this.busy;
    setHidden(this.demoBtn, store.mock);
  }

  private async startDemo(): Promise<void> {
    this.busy = true;
    this.ctx.invalidate();
    try {
      const ok = await this.ctx.store.setDemo(true);
      if (!ok) this.ctx.announce(tr('Não foi possível ligar a demonstração.'));
    } catch {
      this.ctx.announce(tr('Não foi possível falar com o servidor.'));
    } finally {
      this.busy = false;
      this.ctx.invalidate();
    }
  }
}

export class ConnectionBanner implements UiComponent {
  readonly el: HTMLElement;
  private since: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private text: HTMLElement;
  private retry: HTMLElement;

  constructor(private ctx: UiContext) {
    this.text = h('span');
    this.retry = h('span', { class: 'ui-banner__retry' });
    // A reconexão automática (com espera crescente) mora no store; o botão só antecipa a próxima tentativa.
    const retryBtn = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Tentar agora'), on: { click: () => ctx.store.reconnectNow() } });
    this.el = h(
      'div',
      { class: 'ui-banner', role: 'alert', hidden: true },
      h('span', { class: 'ui-banner__dot', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-banner__text' }, this.text, this.retry),
      retryBtn,
    );
  }

  render(): void {
    const { store } = this.ctx;
    // Bullroom: sem o núcleo, a sala perde a cor (styles.css): os preços na tela são antigos
    document.documentElement.classList.toggle('is-core-stale', store.coreStale);
    const conn = store.connection;
    const down = conn === 'connecting' || conn === 'closed';
    if (!down) {
      this.since = null;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      setHidden(this.el, true);
      return;
    }
    this.since ??= Date.now();
    const elapsed = Date.now() - this.since;
    if (elapsed < DISCONNECTED_BANNER_MS) {
      this.timer ??= setTimeout(() => {
        this.timer = null;
        this.ctx.invalidate();
      }, DISCONNECTED_BANNER_MS - elapsed + 50);
      return;
    }
    setText(
      this.text,
      store.core && store.coreState
        ? tr('O OpenSpread parou de responder. Os preços na tela são das {0}, não de agora. Confira o terminal onde ele roda.', [formatClock(store.coreState.at)])
        : store.snapshot
        ? tr('Sem conexão com o servidor do Habblaud há algum tempo. O escritório mostra o último estado conhecido.')
        : tr('O servidor do Habblaud não responde. Confira se ele está rodando (npm run dev ou npm start).'),
    );
    const next = store.nextRetryAt;
    const secs = next === null ? 0 : Math.max(1, Math.ceil((next - Date.now()) / 1000));
    setText(this.retry, next === null ? tr(' Tentando reconectar…') : tr(' Nova tentativa em {0} s.', [secs]));
    setHidden(this.el, false);
    // Atualiza a contagem regressiva a cada segundo enquanto o aviso estiver aberto.
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.ctx.invalidate();
    }, 1_000);
  }
}
