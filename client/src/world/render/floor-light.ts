// Bullroom: luz de pregão. A sala fica em meia-luz e cada mesa acende pelo estado de quem está nela, para o olho achar
// quem opera sem ler número. Ganho e perda acendem com a mesma força. A luz só muda quando o estado muda.
//
// Custo: um mapa de luz em baixa resolução, refeito só quando a chave muda (estado, posição ou transição de alguém);
// por quadro, um drawImage em 'multiply' e um brilho em cache por mesa com posição aberta.
import type { AgentInfo } from '../../../../shared/types';
import { valueTone } from '../../../../shared/trading/rules';
import type { PnlTone } from '../../../../shared/trading/types';
import { TILE } from '../constants';
import type { Sim } from '../sim/sim';
import { rgbCss, mixRgb, WHITE, type Rgb } from './daylight';
import type { LightScene, View } from './lighting';
import { glowSprite } from './props';
import { closedTrade, type TradeSeen } from './trade-fx';

/** Luz de uma mesa: força (0 a 1) e o tom do resultado (null = sem ganho nem perda para mostrar). */
export interface DeskLight {
  level: number;
  tone: PnlTone | null;
}

export const LEVEL = { open: 1, watching: 0.22, off: 0 } as const;

/**
 * Luz de um personagem. Robô: forte com posição aberta, fraca zerado, apagada ejetado ou sem conexão. Corretora: forte
 * nas duas pontas do spread (`edge`), fraca nas outras, sem tom (desvio de preço não é ganho nem perda). Puro.
 */
export function deskLight(info: Pick<AgentInfo, 'status' | 'trading' | 'badge' | 'wallet'>, edge: boolean): DeskLight | null {
  const t = info.trading;
  if (!t && !info.badge && !info.wallet) return null;
  if (info.status === 'offline' || t?.ejectedAt !== undefined) return { level: LEVEL.off, tone: null };
  if (t) {
    if (t.position === 'flat') return { level: LEVEL.watching, tone: null };
    return { level: LEVEL.open, tone: valueTone(t.pnlUsd, 'usd') };
  }
  if (info.wallet) return { level: info.status === 'working' ? LEVEL.open : LEVEL.watching, tone: null };
  return { level: edge ? LEVEL.open : LEVEL.watching, tone: null };
}

/** As pontas da sala: quem está mais barato e quem está mais caro (empatados entram juntos). Todos iguais = ninguém. Puro. */
export function spreadEdges(list: ReadonlyArray<{ id: string; value: number }>): ReadonlySet<string> {
  const values = list.map((x) => x.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return new Set(lo < hi ? list.filter((x) => x.value === lo || x.value === hi).map((x) => x.id) : []);
}

/** Pixels de mundo por pixel do mapa. */
const SCALE = 2;
/** Penumbra das salas de trading, das áreas comuns e da rua (de dia; à noite a rua já está escura). */
const ROOM_DIM: Rgb = [112, 120, 164];
const COMMON_DIM: Rgb = [146, 152, 188];
const STREET_DIM: Rgb = [158, 170, 200];
const TONE_LIGHT: Record<PnlTone, Rgb> = { gain: [200, 255, 218], loss: [255, 206, 202], zero: [250, 250, 255] };
const TONE_GLOW: Record<PnlTone, string> = { gain: '#4ade80', loss: '#f87171', zero: '#7fb8ff' };
/** Constante de tempo (1/s) da mesa acendendo ou apagando. */
const FADE = 5;
/** Duração (ms) do clarão da operação que acabou de fechar. */
const PULSE_MS = 1_100;

const pools = new Map<string, HTMLCanvasElement>();

/** Poça de luz em três degraus nítidos (pixel art, não degradê). */
function poolSprite(c: Rgb): HTMLCanvasElement {
  const key = c.join(',');
  const hit = pools.get(key);
  if (hit) return hit;
  const s = document.createElement('canvas');
  s.width = 36;
  s.height = 30;
  const ctx = s.getContext('2d')!;
  for (const [r, a] of [[1, 0.2], [0.8, 0.32], [0.6, 0.85]] as const) {
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    for (let y = 0; y < 30; y++) {
      const dy = (y + 0.5 - 15) / (15 * r);
      if (Math.abs(dy) >= 1) continue;
      const half = Math.round(18 * r * Math.sqrt(1 - dy * dy));
      ctx.fillRect(18 - half, y, half * 2, 1);
    }
  }
  pools.set(key, s);
  return s;
}

interface Lamp {
  level: number;
  target: number;
  tone: PnlTone | null;
  x: number;
  y: number;
  seen?: TradeSeen;
  pulseAt: number;
  pulseTone: PnlTone;
  alive: boolean;
}

export class FloorLight {
  private lamps = new Map<string, Lamp>();
  /** Força geral (0 = desligada), com transição ao ligar e desligar. */
  private on = 0;
  private started = false;
  private map: HTMLCanvasElement | null = null;
  private key = '';

  constructor(private readonly sim: Sim) {}

  /** `night` 0 a 1 (a rua já escura não escurece de novo); `relief` 0 a 1 alivia a penumbra sob a luz de foco. */
  draw(ctx: CanvasRenderingContext2D, scene: LightScene, view: View, now: number, dt: number, enabled: boolean, night: number, relief: number, reduced: boolean): void {
    // escritório comum (sem sala de trading): nada muda
    enabled = enabled && [...scene.areas.values()].some((v) => isFloor(v.room?.info));
    const k = reduced ? 1 : 1 - Math.exp(-dt * FADE);
    // a primeira vez já entra acesa: a sala não "apaga" na frente de quem abre
    this.on = this.started ? step(this.on, enabled ? 1 : 0, k) : enabled ? 1 : 0;
    this.started = true;
    if (this.on === 0) return;
    this.updateLamps(now, k);
    // em passos: o mapa e a faixa além dele usam o mesmo tom, sem emenda, e a transição não refaz tudo a cada quadro
    relief = Math.round(relief * 10) / 10;
    this.paint(scene, night, relief);
    if (!this.map) return;
    const b = scene.exterior.bounds;
    const x = b.x * TILE;
    const y = b.y * TILE;
    const sx = Math.max(0, Math.floor((view.x0 - x) / SCALE) - 1);
    const sy = Math.max(0, Math.floor((view.y0 - y) / SCALE) - 1);
    const ex = Math.min(this.map.width, Math.ceil((view.x1 - x) / SCALE) + 1);
    const ey = Math.min(this.map.height, Math.ceil((view.y1 - y) / SCALE) + 1);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    if (ex > sx && ey > sy) ctx.drawImage(this.map, sx, sy, ex - sx, ey - sy, x + sx * SCALE, y + sy * SCALE, (ex - sx) * SCALE, (ey - sy) * SCALE);
    // além do mapa, o mesmo tom da rua
    ctx.fillStyle = rgbCss(this.street(night, relief));
    const x1 = x + this.map.width * SCALE;
    const y1 = y + this.map.height * SCALE;
    if (view.y0 < y) ctx.fillRect(view.x0 - 2, view.y0 - 2, view.x1 - view.x0 + 4, y - view.y0 + 2);
    if (view.y1 > y1) ctx.fillRect(view.x0 - 2, y1, view.x1 - view.x0 + 4, view.y1 - y1 + 2);
    const top = Math.max(view.y0 - 2, y);
    const h = Math.min(view.y1 + 2, y1) - top;
    if (h > 0 && view.x0 < x) ctx.fillRect(view.x0 - 2, top, x - view.x0 + 2, h);
    if (h > 0 && view.x1 > x1) ctx.fillRect(x1, top, view.x1 - x1 + 2, h);
    this.drawGlows(ctx, view, now, reduced);
    ctx.restore();
  }

  private street(night: number, relief: number): Rgb {
    return mixRgb(WHITE, STREET_DIM, this.on * (1 - night) * (1 - 0.6 * relief));
  }

  private updateLamps(now: number, k: number): void {
    const byRoom = new Map<string, Array<{ id: string; value: number }>>();
    for (const c of this.sim.chars.values()) {
      if (!c.info.badge || c.info.trading || c.info.status === 'offline') continue;
      const list = byRoom.get(c.info.roomId) ?? [];
      list.push({ id: c.id, value: c.info.badge.value });
      byRoom.set(c.info.roomId, list);
    }
    const edges = new Set<string>();
    for (const list of byRoom.values()) for (const id of spreadEdges(list)) edges.add(id);
    for (const l of this.lamps.values()) l.alive = false;
    for (const c of this.sim.chars.values()) {
      const d = c.gone || c.inside ? null : deskLight(c.info, edges.has(c.id));
      if (!d) continue;
      let l = this.lamps.get(c.id);
      if (!l) this.lamps.set(c.id, (l = { level: d.level, target: d.level, tone: d.tone, x: 0, y: 0, pulseAt: -Infinity, pulseTone: 'zero', alive: true }));
      l.alive = true;
      l.target = d.level;
      l.tone = d.tone;
      l.level = step(l.level, d.level, k);
      // passos de 4 px: quem anda não refaz o mapa a cada quadro
      l.x = Math.round(c.x / 4) * 4;
      l.y = Math.round(c.y / 4) * 4 - 10;
      if (c.info.trading) {
        const r = closedTrade(l.seen, c.info.trading);
        l.seen = r.seen;
        if (r.delta !== null) {
          l.pulseAt = now;
          l.pulseTone = r.delta > 0 ? 'gain' : 'loss';
        }
      }
    }
    for (const [id, l] of this.lamps) if (!l.alive) this.lamps.delete(id);
  }

  private paint(scene: LightScene, night: number, relief: number): void {
    const b = scene.exterior.bounds;
    const w = Math.ceil((b.w * TILE) / SCALE);
    const h = Math.ceil((b.h * TILE) / SCALE);
    let key = `${w}x${h}|${this.on.toFixed(2)}|${night.toFixed(2)}|${relief}`;
    for (const vis of scene.areas.values()) key += `|${vis.id}`;
    for (const l of this.lamps.values()) key += `|${l.x},${l.y},${Math.round(l.level * 16)}${l.tone ?? ''}`;
    if (key === this.key) return;
    if (!this.map || this.map.width !== w || this.map.height !== h) {
      this.map = document.createElement('canvas');
      this.map.width = w;
      this.map.height = h;
    }
    const m = this.map.getContext('2d');
    if (!m) return;
    this.key = key;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalAlpha = 1;
    m.fillStyle = rgbCss(this.street(night, relief));
    m.fillRect(0, 0, w, h);
    m.setTransform(1 / SCALE, 0, 0, 1 / SCALE, -(b.x * TILE) / SCALE, -(b.y * TILE) / SCALE);
    const strength = this.on * (1 - 0.6 * relief);
    for (const vis of scene.areas.values()) {
      const p = vis.px;
      const trading = isFloor(vis.room?.info);
      m.fillStyle = rgbCss(mixRgb(WHITE, trading ? ROOM_DIM : COMMON_DIM, strength));
      m.fillRect(p.x, p.y, p.w, p.h);
      if (!trading) continue;
      // o telão da parede é fonte de luz: não escurece
      for (const s of vis.wallItems) {
        if (s.kind !== 'whiteboard') continue;
        m.globalAlpha = strength;
        m.fillStyle = '#ffffff';
        m.fillRect(s.cx - 32, s.baseY - 26, 64, 24);
        m.globalAlpha = 1;
      }
    }
    for (const l of this.lamps.values()) {
      if (l.level < 0.02) continue;
      m.globalAlpha = l.level;
      m.drawImage(poolSprite(TONE_LIGHT[l.tone ?? 'zero']), l.x - 30, l.y - 25, 60, 50);
    }
    m.globalAlpha = 1;
  }

  /** Halo colorido de quem tem posição aberta e o clarão da operação que fechou (ganho e perda iguais). */
  private drawGlows(ctx: CanvasRenderingContext2D, view: View, now: number, reduced: boolean): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const l of this.lamps.values()) {
      if (l.x < view.x0 - 40 || l.x > view.x1 + 40 || l.y < view.y0 - 40 || l.y > view.y1 + 40) continue;
      const p = (now - l.pulseAt) / PULSE_MS;
      const pulse = p >= 0 && p < 1 ? (reduced ? 0.4 : (1 - p) ** 2) : 0;
      const steady = l.tone && l.tone !== 'zero' ? 0.07 * l.level : 0;
      const a = (steady + 0.55 * pulse) * this.on;
      if (a < 0.02) continue;
      const size = 48 + Math.round(12 * pulse) * 2;
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(TONE_GLOW[pulse > 0 ? l.pulseTone : l.tone!], 48), l.x - size / 2, l.y - size / 2, size, size);
    }
  }
}

function isFloor(info: { trading?: unknown; simulation?: unknown; machines?: unknown; id: string } | undefined): boolean {
  return !!info && !!(info.trading || info.simulation || info.machines || info.id.startsWith('core:wallets:'));
}

const step = (cur: number, want: number, k: number): number => (Math.abs(want - cur) < 0.02 ? want : cur + (want - cur) * k);
