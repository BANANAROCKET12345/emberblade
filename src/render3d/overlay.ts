import { EnemyInstance, PALETTE, RenderSnapshot, Vec2 } from '../types';
import { drawIcon } from '../ui/icons';
import { AimTarget } from '../render/gameRenderer';
import { edgeMarker } from './framing';
import { AIM_HEIGHT, clamp } from './space';

export type Project = (x: number, y: number, height: number) => Vec2;

interface FloatText {
  x: number;
  y: number;
  h: number;
  dx: number;
  text: string;
  color: string;
  size: number;
  age: number;
  life: number;
  bold: boolean;
}

const FONT = '"Ember Num", "Ember Serif", "Noto Serif SC", "Songti SC", serif';

/** Crisp 2D layer above the 3D view: numbers, health bars, crosshair and hints. */
export class Overlay {
  private texts: FloatText[] = [];
  private confirmTimer = 0;
  private confirmColor: string = PALETTE.ivory;
  /** Top edge of the touch buttons in canvas pixels, measured once while the hints are on screen. */
  showNumbers = true;
  mobile = false;
  aim: AimTarget | null = null;
  pointer: Vec2 | null = null;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  addText(x: number, y: number, text: string, color: string, size: number, bold = false, life = 0.7, h = 1.5): void {
    if (this.texts.length > 40) this.texts.shift();
    this.texts.push({ x, y, h, dx: (Math.random() - 0.5) * 54, text, color, size, bold, life, age: 0 });
  }

  confirm(color: string): void {
    this.confirmTimer = 0.2;
    this.confirmColor = color;
  }

  clear(): void {
    this.texts = [];
    this.confirmTimer = 0;
  }

  render(s: RenderSnapshot, dt: number, w: number, h: number, dpr: number, project: Project, heightOf: (e: EnemyInstance) => number): void {
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (s.phase === 'title') return;
    const k = clamp(Math.min(w / 960, h / 600), 0.62, 1.5);

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    for (const e of s.enemies) if (e.alive && !e.isBoss) this.enemyBar(e, project(e.x, e.y, heightOf(e)), k);
    if (s.phase === 'playing') this.offscreen(s, project, w, h, k);
    this.playerTicks(s, project, k);
    this.doorLabels(s, project, k);
    this.chestLabel(s, project, k);

    this.texts = this.texts.filter((t) => (t.age += dt) < t.life);
    for (const t of this.texts) {
      const p = project(t.x, t.y, t.h);
      const u = t.age / t.life;
      const pop = 1 + Math.max(0, 1 - t.age * 9) * 0.55;
      g.globalAlpha = clamp((1 - u) * 2.6, 0, 1);
      g.font = `${t.bold ? 800 : 700} ${(t.size * k * pop).toFixed(1)}px ${FONT}`;
      const half = g.measureText(t.text).width / 2 + 6;
      const x = clamp(p.x + t.dx * k, half, Math.max(half, w - half));
      const y = p.y - (1 - (1 - u) ** 2) * 34 * k;
      g.lineWidth = 3.4 * k;
      g.strokeStyle = 'rgba(8,5,5,0.85)';
      g.strokeText(t.text, x, y);
      g.fillStyle = t.color;
      g.fillText(t.text, x, y);
    }
    g.globalAlpha = 1;
    this.crosshair(s, dt, project, k);
  }

  /** Arrows on the screen edge for enemies the close camera leaves out of the picture. */
  private offscreen(s: RenderSnapshot, project: Project, w: number, h: number, k: number): void {
    const g = this.ctx;
    const side = (this.mobile ? 14 : 22) * k;
    for (const e of s.enemies) {
      if (!e.alive) continue;
      const p = project(e.x, e.y, 0.9);
      const m = edgeMarker(p.x, p.y, w, h, side, 62 * k, side, (this.mobile && h > w ? 200 : 26) * k);
      if (!m) continue;
      const hot = e.state === 'windup' || e.state === 'attack';
      const size = (e.isBoss ? 13 : 9) * k * (hot ? 1.25 : 1);
      g.save();
      g.translate(m.x, m.y);
      g.rotate(m.angle);
      g.globalAlpha = hot ? 0.95 : 0.6;
      g.beginPath();
      g.moveTo(size, 0);
      g.lineTo(-size * 0.7, -size * 0.8);
      g.lineTo(-size * 0.25, 0);
      g.lineTo(-size * 0.7, size * 0.8);
      g.closePath();
      g.lineWidth = 2.4 * k;
      g.strokeStyle = 'rgba(8,5,5,0.85)';
      g.stroke();
      g.fillStyle = e.isBoss || e.elite ? PALETTE.gold : hot ? PALETTE.crimsonBright : PALETTE.ivory;
      g.fill();
      g.restore();
    }
    g.globalAlpha = 1;
  }

  private enemyBar(e: EnemyInstance, p: Vec2, k: number): void {
    if (e.bounty) {
      const bob = Math.sin(performance.now() / 180) * 2 * k;
      drawIcon(this.ctx, 'target', p.x, p.y - 30 * k + bob, 36 * k, PALETTE.gold);
    }
    if (e.hp >= e.maxHp && e.shield <= 0 && !e.elite && e.burnStacks + e.bleedStacks === 0) return;
    const g = this.ctx;
    const w = (e.elite ? 54 : 40) * k;
    const h = 4.5 * k;
    const x = p.x - w / 2;
    const y = p.y - 6 * k;
    g.fillStyle = 'rgba(8,5,5,0.8)';
    g.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
    g.fillStyle = e.elite ? PALETTE.gold : PALETTE.crimsonBright;
    g.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), h);
    if (e.shield > 0) {
      g.fillStyle = PALETTE.frostBright;
      g.fillRect(x, y - 3 * k, w * clamp(e.shield / e.maxHp, 0, 1), 2 * k);
    }
    let i = 0;
    const pips: Array<[number, string]> = [[e.burnStacks, PALETTE.ember], [e.bleedStacks, PALETTE.crimson], [e.chillTimer > 0 ? 1 : 0, PALETTE.frost]];
    for (const [n, color] of pips) {
      g.fillStyle = color;
      for (let j = 0; j < Math.min(5, n); j++) g.fillRect(x + i++ * 5 * k, y + h + 3 * k, 3.4 * k, 3.4 * k);
    }
  }

  private playerTicks(s: RenderSnapshot, project: Project, k: number): void {
    const p = s.player;
    if (!p.alive || p.burrowState !== 'none' || p.dashCharges >= p.maxDashCharges) return;
    const g = this.ctx;
    const c = project(p.x, p.y, 0);
    for (let i = 0; i < p.maxDashCharges; i++) {
      const x = c.x + (i - (p.maxDashCharges - 1) / 2) * 13 * k - 5 * k;
      const fill = i < p.dashCharges ? 1 : i === p.dashCharges ? 1 - clamp(p.dashCooldown / Math.max(0.01, p.dashCooldownMax), 0, 1) : 0;
      g.fillStyle = 'rgba(8,5,5,0.7)';
      g.fillRect(x, c.y + 17 * k, 10 * k, 3 * k);
      g.fillStyle = PALETTE.ivory;
      g.fillRect(x, c.y + 17 * k, 10 * k * fill, 3 * k);
    }
  }

  private doorLabels(s: RenderSnapshot, project: Project, k: number): void {
    const g = this.ctx;
    for (const d of s.doors) {
      if (d.openProgress < 0.4) continue;
      const p = project(d.x + d.width / 2, d.y + d.height, 0);
      const text = d.label;
      g.globalAlpha = clamp((d.openProgress - 0.4) * 2, 0, 1);
      g.font = `700 ${(13 * k).toFixed(1)}px ${FONT}`;
      const w = g.measureText(text).width + 46 * k;
      const h = 25 * k;
      const y = p.y + h * 0.9;
      g.fillStyle = 'rgba(12,8,8,0.86)';
      g.fillRect(p.x - w / 2, y - h / 2, w, h);
      g.lineWidth = d.hovered ? 2.4 : 1.2;
      g.strokeStyle = d.accent;
      g.strokeRect(p.x - w / 2, y - h / 2, w, h);
      g.fillStyle = PALETTE.ivory;
      g.fillText(text, p.x + 11 * k, y + 0.5);
      drawIcon(g, d.icon, p.x - w / 2 + 16 * k, y, 16 * k, d.accent);
    }
    g.globalAlpha = 1;
  }

  private chestLabel(s: RenderSnapshot, project: Project, k: number): void {
    if (s.chest?.state !== 'ready' || !s.doorsOpen) return;
    const g = this.ctx;
    const p = project(s.chest.x, s.chest.y, 1.9);
    g.font = `700 ${(15 * k).toFixed(1)}px ${FONT}`;
    g.lineWidth = 3.4 * k;
    g.strokeStyle = 'rgba(8,5,5,0.9)';
    g.strokeText('斩开：迎战伏兵，多得一份神佑', p.x, p.y);
    g.fillStyle = PALETTE.emeraldBright;
    g.fillText('斩开：迎战伏兵，多得一份神佑', p.x, p.y);
  }

  /** Projects through the camera before shake, so the crosshair stays exactly under the mouse. */
  steady: Project | null = null;

  private crosshair(s: RenderSnapshot, dt: number, project: Project, k: number): void {
    this.confirmTimer = Math.max(0, this.confirmTimer - dt);
    if (s.phase !== 'playing') return;
    const g = this.ctx;
    const hit = this.confirmTimer / 0.2;
    if (this.aim) {
      const parry = this.aim.kind === 'projectile';
      const p = project(this.aim.x, this.aim.y, parry ? 0.55 : 0.05);
      g.strokeStyle = parry ? PALETTE.gold : PALETTE.crimsonBright;
      g.lineWidth = 2 * k;
      const r = (parry ? 17 : 27) * k;
      const spin = s.elapsedTime * 1.6;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.ellipse(p.x, p.y, r, parry ? r : r * 0.8, 0, spin + i * 1.571, spin + i * 1.571 + 0.8);
        g.stroke();
      }
    } else if (this.pointer) {
      const p = (this.steady ?? project)(this.pointer.x, this.pointer.y, AIM_HEIGHT);
      const gap = (6 + hit * 5) * k;
      const len = 7 * k;
      for (const [color, width] of [['rgba(8,5,5,0.8)', 4], [hit > 0 ? this.confirmColor : PALETTE.ivory, 1.9]] as const) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          g.moveTo(p.x + dx * gap, p.y + dy * gap);
          g.lineTo(p.x + dx * (gap + len), p.y + dy * (gap + len));
        }
        g.stroke();
      }
      g.fillStyle = PALETTE.crimsonBright;
      g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
  }
}
