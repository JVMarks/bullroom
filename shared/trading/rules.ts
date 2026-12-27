// Regras puras do robô de trading: status na sala, ejeção, cor e texto do PL.
import type { AgentStatus } from '../types';
import type { BotTrading, PnlTone, ValueUnit } from './types';

/** Posicionado opera na mesa ('working'), zerado circula ('idle'), ejetado vai embora ('offline'). */
export function botStatus(t: BotTrading): AgentStatus {
  if (t.ejectedAt !== undefined) return 'offline';
  return t.position === 'flat' ? 'idle' : 'working';
}

/** Atingiu a perda diária máxima. */
export function shouldEject(t: BotTrading): boolean {
  return t.pnlUsd <= -t.dailyLossLimitUsd;
}

/** Formatadores prontos por idioma e casas: criar um Intl.NumberFormat a cada quadro custava mais que desenhar o número. */
const formatters = new Map<string, Intl.NumberFormat>();
function fixed(locale: string, digits: number): Intl.NumberFormat {
  const key = `${locale}|${digits}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })));
  return f;
}

const cents = (usd: number): number => Math.round(usd * 100);

/** Tom do balão pelo valor já arredondado em centavos: -0,004 é zero, não perda. */
export function pnlTone(usd: number): PnlTone {
  const c = cents(usd);
  return c > 0 ? 'gain' : c < 0 ? 'loss' : 'zero';
}

/** "+$4,01" (pt-BR), "-$0.39" (en). Sinal sempre; zero sai "+$0,00", nunca "-$0,00". */
export function formatPnl(usd: number, locale: string): string {
  const c = cents(usd);
  const n = fixed(locale, 2).format(Math.abs(c) / 100);
  return `${c < 0 ? '-' : '+'}$${n}`;
}

/** Casas decimais de cada unidade (moeda de rede: o bastante para ver o resultado de uma carteira pequena). */
const DIGITS: Readonly<Record<Exclude<ValueUnit, 'usd'>, number>> = { pct: 2, bp: 1, sol: 2, eth: 3, btc: 4 };
const SUFFIX: Readonly<Record<Exclude<ValueUnit, 'usd'>, string>> = { pct: '%', bp: ' bp', sol: ' SOL', eth: ' ETH', btc: ' BTC' };

/** Tom pelo valor como ele aparece na unidade (0,004 SOL é "+0,00 SOL": zero, não ganho). */
export function valueTone(v: number, unit: ValueUnit | undefined): PnlTone {
  if (!unit || unit === 'usd') return pnlTone(v);
  const r = Math.round(v * 10 ** DIGITS[unit]);
  return r > 0 ? 'gain' : r < 0 ? 'loss' : 'zero';
}

/** Valor com sinal na unidade: usd "+$4,01", pct "-0,20%", bp "+1,3 bp", sol "+1,20 SOL". Zero arredondado sai com "+". */
export function formatValue(v: number, unit: ValueUnit | undefined, locale: string): string {
  if (!unit || unit === 'usd') return formatPnl(v, locale);
  const digits = DIGITS[unit];
  const k = 10 ** digits;
  const r = Math.round(v * k);
  const n = fixed(locale, digits).format(Math.abs(r) / k);
  return `${r < 0 ? '-' : '+'}${n}${SUFFIX[unit]}`;
}

/** Casas decimais que fazem diferença: 5 perto de 1 dólar, 2 em preços altos, mais em moedas de centavos. */
export function priceDigits(price: number): number {
  const p = Math.abs(price);
  if (p >= 1000) return 2;
  if (p >= 10) return 3;
  if (p >= 0.1 || p === 0) return 5;
  return Math.min(10, 4 - Math.floor(Math.log10(p)));
}
