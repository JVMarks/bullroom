// Bullroom: rótulos da barra lateral e do painel para robôs (simulados) e corretoras observadas (ao vivo).
// Cada função devolve null para agentes comuns, que ficam com os rótulos do habblaud. Puro (testável).
import type { AgentInfo, RoomInfo } from '../../../shared/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { formatPnl, formatValue, pnlTone, valueTone } from '../../../shared/trading/rules';
import type { PnlTone } from '../../../shared/trading/types';

type Who = Pick<AgentInfo, 'trading' | 'badge' | 'wallet'>;

/** No lugar do "Principal": a posição do robô, ou "corretora". */
export function tradingRoleLabel(a: Who): string | null {
  const t = a.trading;
  if (t) {
    if (t.ejectedAt !== undefined) return tr('ejetado');
    if (t.simulated) return t.parked ? tr('parado') : tr('esperando');
    return t.position === 'long' ? tr('comprado') : t.position === 'short' ? tr('vendido') : tr('zerado');
  }
  if (a.wallet) return tr('carteira');
  return a.badge ? tr('corretora') : null;
}

/** O número de cada um na lista, o mesmo do balão na sala: PL do robô, distância da corretora ou resultado da carteira. */
export function tradingValue(a: Who): { text: string; tone: PnlTone } | null {
  if (a.trading) return { text: formatPnl(a.trading.pnlUsd, intlLocale()), tone: pnlTone(a.trading.pnlUsd) };
  if (a.badge) return { text: formatValue(a.badge.value, a.badge.unit, intlLocale()), tone: valueTone(a.badge.value, a.badge.unit) };
  return null;
}

/** No lugar de "Trabalhando" / "Ocioso": "Operando", "Zerado", "Ejetado" ou "Ao vivo". */
export function tradingStatusLabel(a: Who): string | null {
  const t = a.trading;
  if (t) {
    if (t.ejectedAt !== undefined) return tr('Ejetado');
    if (t.simulated) return t.parked ? tr('Parado: sem saldo') : tr('Esperando oportunidade');
    return t.position === 'flat' ? tr('Zerado') : tr('Operando');
  }
  if (a.wallet) return a.wallet.chain === 'bitcoin' ? tr('Ao vivo') : a.wallet.open ? tr('Posição aberta') : tr('Zerada');
  return a.badge ? tr('Ao vivo') : null;
}

/** Título do painel: "Robô" ou "Corretora" (no lugar de "Agente"). */
export function tradingHeading(a: Who): string | null {
  return a.trading ? tr('Robô') : a.wallet ? tr('Carteira') : a.badge ? tr('Corretora') : null;
}

/** Sala do Bullroom (par, carteiras, máquinas, simulação ou simulador): não tem pasta nem conta do Claude Code. */
export function isBullroomRoom(r: Pick<RoomInfo, 'path' | 'trading' | 'machines' | 'simulation'>): boolean {
  return !!(r.trading || r.machines || r.simulation) || /^(openspread|sim):\/\//.test(r.path);
}

/** Título da lista de quem está na sala, no lugar de "Agentes". null = sala comum. */
export function roomMembersTitle(agents: readonly Who[]): string | null {
  if (!agents.length) return null;
  if (agents.every((a) => a.trading)) return tr('Robôs');
  if (agents.every((a) => a.wallet)) return tr('Carteiras');
  if (agents.every((a) => a.badge && !a.trading && !a.wallet)) return tr('Corretoras');
  if (agents.every((a) => a.trading || a.wallet || a.badge)) return tr('Na sala');
  return null;
}

/** Linha de atividade sem nenhuma operação ainda (no lugar de "Aguardando instruções"). */
export function tradingActivityFallback(a: Who): string | null {
  // comprado ou vendido sem linha no feed: a posição já existia quando a página abriu
  if (a.trading && !a.trading.simulated && a.trading.position !== 'flat' && a.trading.ejectedAt === undefined) return tr('posição aberta');
  return a.trading || a.wallet ? tr('sem operação ainda') : a.badge ? tr('ao vivo') : null;
}

/** Última atividade que fechou uma operação: o resultado diz mais que "COMPRA" ao lado de "zerado". */
export function closedActivityText(resultUsd: number | undefined): string | null {
  return resultUsd === undefined ? null : tr('fechou com {0}', [formatPnl(resultUsd, intlLocale())]);
}
