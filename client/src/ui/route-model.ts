// Bullroom: a conta por trás do spread da placa (de onde vem, quanto as taxas levam, quanto falta para empatar).
// Puro (testável): sem DOM e sem rede.
import { effectiveNet } from '../../../shared/core/to-office';
import type { PairState } from '../../../shared/core/types';

export interface RoutePrice {
  exchange: string;
  bid: number;
  ask: number;
  /** Esta corretora é a compra ou a venda da melhor rota. */
  side: 'buy' | 'sell' | null;
}

export interface Route {
  buyOn: string;
  sellOn: string;
  buyAt: number;
  sellAt: number;
  /** Parcelas em %, com sinal: somadas, dão `net`. */
  gross: number;
  buyFee: number;
  sellFee: number;
  /** Saque em % (negativo); null = não entrou na conta. */
  withdraw: number | null;
  /** Só quando o núcleo manda a informação de saque. */
  withdrawAsset: string | null;
  /** Falta o usuário informar a taxa de saque. */
  withdrawMissing: boolean;
  net: number;
}

/** A melhor rota do par, aberta em parcelas; null sem rota ou sem a cotação das duas pontas. */
export function routeOf(p: PairState | undefined): Route | null {
  const b = p?.best;
  if (!p || !b) return null;
  const buy = p.quotes.find((q) => q.exchange === b.buyOn);
  const sell = p.quotes.find((q) => q.exchange === b.sellOn);
  if (!buy || !sell) return null;
  const t = b.transfer;
  return {
    buyOn: b.buyOn,
    sellOn: b.sellOn,
    buyAt: buy.ask,
    sellAt: sell.bid,
    gross: b.grossPct,
    buyFee: -buy.takerFee * 100,
    sellFee: -sell.takerFee * 100,
    withdraw: t && t.netPct !== null && t.costPct !== null ? -t.costPct : null,
    withdrawAsset: t?.asset ?? null,
    withdrawMissing: t?.missing === 'fee',
    net: effectiveNet(b),
  };
}

/** Preços do par, com as pontas da rota em cima (compra, venda) e o resto por ordem de preço de compra. */
export function routePrices(p: PairState | undefined): RoutePrice[] {
  const rank = { buy: 0, sell: 1 };
  return (p?.quotes ?? [])
    .map((q): RoutePrice => ({ exchange: q.exchange, bid: q.bid, ask: q.ask, side: q.exchange === p!.best?.buyOn ? 'buy' : q.exchange === p!.best?.sellOn ? 'sell' : null }))
    .sort((a, b) => (a.side ? rank[a.side] : 2) - (b.side ? rank[b.side] : 2) || a.ask - b.ask);
}
