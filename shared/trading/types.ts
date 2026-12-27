// Tipos de trading do Bullroom: o que cada robô (agente) e a carteira levam no snapshot.
// Código puro: sem APIs de Node nem de DOM.

export type BotPosition = 'long' | 'short' | 'flat';

/** Unidade de um valor mostrado (balão, placa, telão, carteira). Ausente = 'usd'. */
/** usd/pct/bp: robôs e corretoras; sol/eth/btc: resultado de carteira on-chain na moeda da própria rede. */
export type ValueUnit = 'usd' | 'pct' | 'bp' | 'sol' | 'eth' | 'btc';

/** Estado de trading de um robô. Vai em AgentInfo.trading. */
export interface BotTrading {
  /** Nome da corretora (ex.: "Binance"). */
  exchange: string;
  /** Par negociado (ex.: "BTC/USDT"); é também o nome da sala. */
  pair: string;
  /** Nome da estratégia (ex.: "Spread"). */
  strategy: string;
  position: BotPosition;
  /** PL em dólares: do dia nos robôs do simulador; acumulado nos do motor de paper (ver `pnlTodayUsd`). */
  pnlUsd: number;
  /** Motor de paper: robô simulado sobre o livro real. Nunca aparece junto de dado ao vivo sem esta marca. */
  simulated?: true;
  /** Motor de paper: PL do dia, que é o que o limite de perda olha. */
  pnlTodayUsd?: number;
  /** Motor de paper: parado por falta de saldo em uma das corretoras. */
  parked?: true;
  /** Perda diária máxima (positivo): ao chegar a -limite, o robô é ejetado. */
  dailyLossLimitUsd: number;
  /** Epoch ms da ejeção. Presente = ejetado (não volta a operar no dia). */
  ejectedAt?: number;
  /** Capital alocado ao robô (base da comparação com segurar BTC). */
  capitalUsd?: number;
  /** Estatísticas para o cartão do robô. */
  stats?: BotStats;
}

/** Uma operação fechada: do primeiro ao último instante, com o resultado. */
export interface BotDeal {
  /** Epoch ms da abertura; igual a `at` quando a operação é instantânea (arbitragem do motor de paper). */
  openedAt: number;
  at: number;
  /** Ausente na arbitragem, que compra e vende ao mesmo tempo. */
  side?: 'long' | 'short';
  pnlUsd: number;
  /** Fechada pelo limite de perda do dia. */
  ejected?: true;
}

/** Robô ejetado que já saiu da sala: continua no placar, para o pior resultado não sumir. */
export interface GoneBot {
  id: string;
  name: string;
  pair: string;
  pnlUsd: number;
  trades: number;
  wins: number;
}

/** Estatísticas de um robô (cartão do robô). */
export interface BotStats {
  /** Posições fechadas (inclui a fechada pela ejeção). */
  trades: number;
  /** Posições fechadas com o PL acima do da abertura. */
  wins: number;
  peakPnlUsd: number;
  maxDrawdownUsd: number;
  /** Últimas operações fechadas, da mais antiga para a mais nova. */
  deals?: readonly BotDeal[];
  /** Posição aberta agora: quando abriu e o PL do robô naquele instante. */
  open?: { at: number; pnlUsd: number };
  /** PL do robô ao longo do tempo (máx. 360 pontos). */
  series: Array<{ at: number; pnlUsd: number }>;
  /** Preço do BTC quando o robô começou e agora (comparação com segurar BTC). */
  btcStartUsd: number;
  btcNowUsd: number;
}

/** PL de uma sala (soma dos robôs, ejetados inclusive). Vai em RoomInfo.trading. */
export interface RoomTrading {
  /** Valor da sala; com `unit` 'pct', o melhor spread líquido (ex.: -0,19 = -0,19%). */
  pnlUsd: number;
  unit?: ValueUnit;
  series: Array<{ at: number; pnlUsd: number }>;
}

/** Resumo da carteira. Vai em OfficeSnapshot.portfolio. */
export interface PortfolioInfo {
  /** true = dados do simulador (a interface mostra o selo SIMULATED); false = ao vivo, só leitura. */
  simulated: boolean;
  /** Unidade de `totalPnlUsd` e da série (ausente = 'usd'). */
  unit?: ValueUnit;
  totalPnlUsd: number;
  /** Robôs presentes no snapshot. */
  bots: number;
  /** Robôs posicionados agora. */
  trading: number;
  /** Robôs ejetados hoje. */
  ejected: number;
  /** Simulador: ejetados que já saíram da sala. */
  gone?: readonly GoneBot[];
  /** PL total ao longo do tempo, do mais antigo para o mais recente. */
  series: Array<{ at: number; pnlUsd: number }>;
  /** Ao vivo (núcleo do OpenSpread): cada corretora lida e se está respondendo. Ausente no simulador. */
  sources?: Array<{ id: string; name: string; ok: boolean; error?: string }>;
  /** Ao vivo: em quantas salas o líquido já inclui o saque, de quantas, e o tamanho da operação usado. */
  transfer?: { included: number; total: number; sizeUsd: number };
  /** Ao vivo com o motor de paper: resultado simulado, em dólar. Nunca soma com `totalPnlUsd`. Robôs parados pelo usuário só contam no PL. */
  paper?: { pnlUsd: number; bots: number; trading: number; ejected: number };
}

export type PnlTone = 'gain' | 'loss' | 'zero';
