import { EnemyInstance, PALETTE, RenderSnapshot, Vec2 } from '../types';
import { drawIcon } from '../ui/icons';
import { AimTarget } from '../render/gameRenderer';
import { clamp } from './space';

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
  private hintAlpha = 1;
  /** Top edge of the touch buttons in canvas pixels, measured once while the hints are on screen. */
  private deckTop = { w: 0, h: 0, y: 0 };
  showHints = true;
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
    this.playerTicks(s, project, k);
    this.doorLabels(s, project, k);
    this.chestLabel(s, project, k);
    this.hints(s, dt, w, h, project, k);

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

  private hints(s: RenderSnapshot, dt: number, w: number, h: number, project: Project, k: number): void {
    const on = this.showHints && s.phase === 'playing' && s.act === 1 && s.roomInAct === 1 && !s.arena.isBossArena && !s.roomCleared;
    this.hintAlpha += ((on ? 1 : 0) - this.hintAlpha) * Math.min(1, dt * 4.5);
    if (this.hintAlpha < 0.02) return;
    const lines = this.mobile
      ? ['左摇杆移动 · 右侧按键斩击 / 潜地 / 闪避', '挥斩血红弹幕，三倍伤害弹回去']
      : ['WASD 移动 · 左键斩击弹反 · 右键潜地破土 · 空格冲刺 · Q 奥义', '挥斩血红弹幕，三倍伤害弹回去 · 清场后步入上方传送门'];
    const g = this.ctx;
    const base = project(480, 500, 0);
    const step = (this.mobile ? 28 : 22) * k;
    // The camera follows the hero on phones, so keep the lines from sliding under the thumbs
    const floor = w < h ? this.touchTop(w, h) : h; // Sideways, the buttons sit beside the text
    const y = this.mobile ? Math.min(base.y, floor - step - 18 * k) : base.y;
    lines.forEach((t, i) => {
      g.globalAlpha = this.hintAlpha * (i ? 0.7 : 0.88);
      g.font = `600 ${((this.mobile ? 21 : 14.5) * k).toFixed(1)}px ${FONT}`;
      const x = this.mobile ? w / 2 : base.x;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(8,5,5,0.8)';
      g.strokeText(t, x, y + i * step);
      g.fillStyle = i ? PALETTE.gold : PALETTE.ivory;
      g.fillText(t, x, y + i * step);
    });
    g.globalAlpha = 1;
  }

  private touchTop(w: number, h: number): number {
    const d = this.deckTop;
    if (d.w === w && d.h === h) return d.y;
    const view = this.ctx.canvas.getBoundingClientRect();
    let top = Infinity;
    for (const b of document.querySelectorAll('#touch-controls .touch-btn, #touch-controls .touch-joystick-zone')) {
      const r = b.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    if (!Number.isFinite(top) || view.height === 0) return h;
    this.deckTop = { w, h, y: ((top - view.top) * h) / view.height };
    return this.deckTop.y;
  }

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
      const p = project(this.pointer.x, this.pointer.y, 0);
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
