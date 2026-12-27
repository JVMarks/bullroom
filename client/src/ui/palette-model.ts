// Bullroom: busca da paleta de comandos (Ctrl+K). Puro (testável): sem DOM.
import type { AgentInfo } from '../../../shared/types';

export interface PaletteItem {
  id: string;
  /** Título do grupo na lista. */
  group: string;
  label: string;
  /** O que faz, em uma linha. */
  hint?: string;
  /** Outras palavras que também encontram o item. */
  keywords?: string;
  /** Aviso curto à direita (ex.: só funciona ao vivo). */
  tag?: string;
  /** Atalho de teclado que faz o mesmo. */
  shortcut?: string;
  /** Só aparece quando há busca (robôs: seriam dezenas de linhas na lista inicial). */
  searchOnly?: boolean;
  run(): void;
}

/** Sem acento e minúsculo: "Análises" e "analises" são a mesma busca. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Nota de um item para a busca; 0 = não aparece. Todas as palavras digitadas precisam existir em algum campo. */
export function scoreItem(item: Pick<PaletteItem, 'label' | 'hint' | 'keywords'>, query: string): number {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const label = fold(item.label);
  const rest = fold(`${item.keywords ?? ''} ${item.hint ?? ''}`);
  let total = 0;
  for (const w of words) {
    if (label.startsWith(w)) total += 100;
    else if (label.split(/[\s/·]+/).some((p) => p.startsWith(w))) total += 60;
    else if (label.includes(w)) total += 30;
    else if (rest.includes(w)) total += 10;
    else return 0;
  }
  return total;
}

/** Itens da busca, do melhor para o pior; no empate, vale a ordem original. Sem busca, a lista inicial na ordem dada. */
export function searchItems(items: readonly PaletteItem[], query: string, max = 40): PaletteItem[] {
  if (!query.trim()) return items.filter((i) => !i.searchOnly).slice(0, max);
  return items
    .map((item, i) => ({ item, i, s: scoreItem(item, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, max)
    .map((x) => x.item);
}

/** Quem está melhor e quem está pior agora (ejetados fora). null quando não há dois valores diferentes. */
export function extremes<T extends Pick<AgentInfo, 'trading' | 'badge'>>(agents: readonly T[]): { best: T; worst: T } | null {
  const value = (a: T) => (a.trading ? (a.trading.ejectedAt === undefined ? a.trading.pnlUsd : undefined) : a.badge?.value);
  // robôs e corretoras usam unidades diferentes: só compara dentro do mesmo tipo
  const bots = agents.filter((a) => a.trading);
  const list = (bots.length ? bots : agents).filter((a) => value(a) !== undefined);
  if (!bots.length && new Set(list.map((a) => a.badge?.unit)).size > 1) return null;
  if (list.length < 2) return null;
  let best = list[0];
  let worst = list[0];
  for (const a of list) {
    if (value(a)! > value(best)!) best = a;
    if (value(a)! < value(worst)!) worst = a;
  }
  return value(best) === value(worst) ? null : { best, worst };
}
