/*
 * The sky-ship scene (PixiJS v8): sky by the crew's best streak (dawn, day, sunset, aurora), clouds
 * sliding by, the patchwork sail and the rigging with one pennant per streak day, Polly on her
 * rope perch, feather puffs and confetti feathers. The renderer never decides game logic: the app
 * tells it what happened (squawk, solve, mood) and it only shows it.
 */
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import type { Mark, Mood, Sky } from "@polly/sim";
import { reduced } from "../motion";
import { Polly, type TrickId } from "./polly";

const INK = 0x1d1a24;
const SKIES: Record<Sky, [number, number, number]> = {
  dawn: [0xffd9c2, 0xffeedd, 0xcfe9f5],
  day: [0x8fd0f0, 0xbfe6f7, 0xe8f6fb],
  sunset: [0xff9a76, 0xffc58a, 0xffe7b3],
  aurora: [0x1f2b5a, 0x35477e, 0x5a6aa6],
};
const PENNANT = [0xef6b5b, 0xffc93c, 0x8fc1ff, 0xb5e08a, 0xc9a7f2, 0xffa8c8, 0x8fe3d0];
const FEATHER_COLS = [0xef6b5b, 0xffc93c, 0x1f9e95, 0x3d7fd1, 0xf2b33d, 0xffa8c8, 0xffffff];

interface Particle { g: Graphics; x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number; max: number; sway: number; kind: "feather" | "crumb" | "z" | "note" }

const lerp = (a: number, b: number, t: number) => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};

export class Scene {
  app = new Application();
  readonly polly = new Polly();
  private sky = new Graphics();
  private aurora = new Graphics();
  private clouds: { g: Graphics; speed: number; w: number }[] = [];
  private sail = new Graphics();
  private rig = new Graphics();
  private perch = new Graphics();
  private fx = new Container();
  private parts: Particle[] = [];
  private w = 1;
  private h = 1;
  private skyKind: Sky = "dawn";
  private pennants = { small: 0, flags: 0 };
  private golden = false;
  private t = 0;
  private zT = 0;
  private noteT = 0;
  ready = false;
  /** Polly's head position in CSS pixels (for the speech bubble). */
  headAt = { x: 0, y: 0 };
  onTapPolly: () => void = () => undefined;

  async init(host: HTMLElement) {
    await this.app.init({ backgroundAlpha: 0, antialias: true, resolution: Math.min(devicePixelRatio || 1, 2), autoDensity: true, width: 10, height: 10 });
    this.app.canvas.setAttribute("aria-hidden", "true");
    const root = this.app.stage;
    root.addChild(this.sky, this.aurora);
    for (let i = 0; i < 4; i++) {
      const g = new Graphics();
      const w = 70 + i * 18;
      g.ellipse(0, 0, w * 0.5, w * 0.2).fill({ color: 0xffffff, alpha: 0.9 });
      g.circle(-w * 0.16, -w * 0.12, w * 0.2).fill({ color: 0xffffff, alpha: 0.9 });
      g.circle(w * 0.12, -w * 0.16, w * 0.24).fill({ color: 0xffffff, alpha: 0.9 });
      this.clouds.push({ g, speed: 6 + i * 3, w });
      root.addChild(g);
    }
    root.addChild(this.sail, this.rig, this.perch, this.polly, this.fx);
    this.polly.onPuff = (kind, x, y) => this.puff(kind, x, y);
    this.polly.on("pointertap", () => this.onTapPolly());
    this.app.ticker.add((tk) => this.update(tk.deltaMS / 1000));
    this.ready = true;
    this.attach(host);
  }

  private ro: ResizeObserver | null = null;
  /** Puts the canvas into `host` and follows its size (Pixi's resizeTo only follows the window). */
  attach(host: HTMLElement) {
    if (!this.ready) return;
    if (this.app.canvas.parentElement !== host) host.appendChild(this.app.canvas);
    this.ro?.disconnect();
    this.ro = new ResizeObserver(() => this.resize(host.clientWidth, host.clientHeight));
    this.ro.observe(host);
    this.resize(host.clientWidth, host.clientHeight);
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.w = w; this.h = h;
    this.app.renderer.resize(w, h);
    this.layout();
  }

  setSky(s: Sky) { if (s !== this.skyKind) { this.skyKind = s; this.layout(); } }
  setPennants(p: { small: number; flags: number }) {
    if (p.small !== this.pennants.small || p.flags !== this.pennants.flags) { this.pennants = { ...p }; this.drawRig(); }
  }
  setTricks(t: readonly TrickId[]) {
    this.polly.setTricks(t);
    const g = t.includes("golden_perch");
    if (g !== this.golden) { this.golden = g; this.drawPerch(); }
  }
  setMood(m: Mood, asleep: boolean) { this.polly.setMood(m, asleep); }

  private get tiny() { return this.h < 150 || this.w < 140; }

  private layout() {
    if (!this.ready) return;
    const { w, h } = this;
    // sky in soft bands (no gradient shader needed)
    const [top, mid, bot] = SKIES[this.skyKind];
    const g = this.sky.clear();
    const n = 24;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const col = t < 0.5 ? lerp(top, mid, t * 2) : lerp(mid, bot, (t - 0.5) * 2);
      g.rect(0, (h * i) / n, w, h / n + 1).fill(col);
    }
    this.aurora.clear();
    if (this.skyKind === "aurora") {
      for (const [col, y0, amp] of [[0x7df0c0, 0.18, 14], [0xc79cff, 0.3, 10]] as const) {
        this.aurora.moveTo(0, h * y0);
        for (let x = 0; x <= w; x += 20) this.aurora.lineTo(x, h * y0 + Math.sin(x / 40) * amp);
        this.aurora.stroke({ width: 18, color: col, alpha: 0.28, cap: "round" });
      }
      for (let i = 0; i < 18; i++) this.aurora.circle((i * 97) % w, ((i * 53) % (h * 0.5)) + 6, 1.4).fill({ color: 0xffffff, alpha: 0.8 });
    }
    this.clouds.forEach((c, i) => {
      c.g.y = h * (0.12 + i * 0.13);
      if (c.g.x === 0) c.g.x = (w * (i * 0.3 + 0.15)) % w;
      c.g.scale.set(Math.max(0.5, Math.min(1.2, h / 260)));
      c.g.visible = !this.tiny;
      c.g.alpha = this.skyKind === "aurora" ? 0.25 : 1;
    });
    // Polly: about 60 % of the stage height, on the perch
    const s = this.tiny ? Math.min(h / 118, w / 92) : Math.min((h * 0.58) / 115, (w * 0.34) / 90, 2.6);
    this.polly.setSize(s);
    this.polly.position.set(this.perchX(), this.perchY());
    this.headAt = { x: this.perchX() + 8 * s, y: this.perchY() - 100 * s };
    this.drawSail();
    this.drawRig();
    this.drawPerch();
  }

  private perchX() { return this.tiny ? this.w * 0.5 : this.w * 0.62; }
  private perchY() { return this.tiny ? this.h * 0.97 : this.h * 0.88; }

  private drawSail() {
    const { w, h } = this;
    const g = this.sail.clear();
    if (this.tiny) return;
    const bottom = h * 0.2;
    g.moveTo(-10, -10).lineTo(w * 0.72, -10).quadraticCurveTo(w * 0.5, bottom * 0.55, w * 0.12, bottom).quadraticCurveTo(-4, bottom + 6, -10, bottom * 0.7).closePath()
      .fill(0xfff3dc).stroke({ width: 3, color: INK, join: "round" });
    // quilt patches with stitches
    const patches: [number, number, number, number, number][] = [[0.06, 0.02, 0.1, 0.07, 0xffb4a0], [0.24, 0.0, 0.12, 0.06, 0xbfe6f7], [0.42, 0.01, 0.09, 0.05, 0xfff0a8], [0.12, 0.1, 0.08, 0.06, 0xc9e8b0]];
    for (const [x, y, pw, ph, col] of patches) {
      const px = w * x, py = h * y + 4, ww = w * pw, hh = h * ph;
      if (py + hh > bottom * 0.9) continue;
      g.roundRect(px, py, ww, hh, 4).fill(col).stroke({ width: 1.6, color: INK, alpha: 0.6 });
      for (let k = 6; k < ww - 4; k += 7) g.moveTo(px + k, py - 2).lineTo(px + k + 3, py - 2).stroke({ width: 1.4, color: INK, alpha: 0.5 });
    }
  }

  private drawRig() {
    const { w, h } = this;
    const g = this.rig.clear();
    if (this.tiny) return;
    const x0 = w * 0.04, y0 = h * 0.06, x1 = w * 1.02, y1 = h * 0.3, cx = w * 0.55, cy = h * 0.34;
    g.moveTo(x0, y0).quadraticCurveTo(cx, cy, x1, y1).stroke({ width: 3, color: 0x8a6a4a, cap: "round" });
    g.moveTo(x0, y0).quadraticCurveTo(cx, cy, x1, y1).stroke({ width: 1, color: INK, alpha: 0.4 });
    const at = (t: number) => ({ x: (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, y: (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1 });
    const { small, flags } = this.pennants;
    const total = small + flags;
    const size = Math.max(9, Math.min(18, h * 0.06));
    for (let i = 0; i < total; i++) {
      const t = 0.08 + (0.86 * (i + 0.5)) / Math.max(total, 7);
      const p = at(t);
      const col = PENNANT[i % PENNANT.length]!;
      if (i < flags) {
        // a big swallow-tail flag per full week
        g.poly([p.x - size * 0.7, p.y, p.x + size * 0.7, p.y, p.x + size * 0.7, p.y + size * 1.6, p.x, p.y + size * 1.15, p.x - size * 0.7, p.y + size * 1.6])
          .fill(col).stroke({ width: 2, color: INK, join: "round" });
        g.star(p.x, p.y + size * 0.6, 5, size * 0.3, size * 0.13).fill(0xffffff);
      } else {
        g.poly([p.x - size * 0.45, p.y, p.x + size * 0.45, p.y, p.x, p.y + size]).fill(col).stroke({ width: 2, color: INK, join: "round" });
      }
    }
  }

  private drawPerch() {
    const g = this.perch.clear();
    const s = this.polly.scale.y || 1;
    const x = this.perchX(), y = this.perchY();
    const half = Math.min(this.w * 0.3, 70 * s);
    const wood = this.golden ? 0xf2c14e : 0xa8643c;
    if (!this.tiny) {
      g.moveTo(x - half + 6, y).lineTo(x - half * 0.7, 0).stroke({ width: 2.4, color: 0x8a6a4a });
      g.moveTo(x + half - 6, y).lineTo(x + half * 0.7, 0).stroke({ width: 2.4, color: 0x8a6a4a });
    }
    g.roundRect(x - half, y - 4 * s, half * 2, 8 * s, 4 * s).fill(wood).stroke({ width: Math.max(1.6, 2.4 * s * 0.6), color: INK });
    if (this.golden) g.circle(x - half * 0.6, y - 1 * s, 1.6 * s).fill(0xffffff);
  }

  // ---------------------------------------------------------------- effects

  /** Particles in Polly-local coordinates (feather puff / crumb). */
  private puff(kind: "feather" | "crumb", lx: number, ly: number) {
    if (reduced()) return;
    const p = this.polly;
    const x = p.x + lx * p.scale.x, y = p.y + ly * p.scale.y;
    const n = kind === "feather" ? 3 : 4;
    for (let i = 0; i < n; i++) this.spawn(kind, x, y, (Math.random() - 0.5) * 80, -40 - Math.random() * 60);
  }

  private spawn(kind: Particle["kind"], x: number, y: number, vx: number, vy: number, col?: number) {
    if (this.parts.length >= 60) return;
    const g = new Graphics();
    const s = Math.max(0.6, this.polly.scale.y);
    if (kind === "feather") {
      const c = col ?? FEATHER_COLS[(Math.random() * FEATHER_COLS.length) | 0]!;
      g.ellipse(0, 0, 3 * s, 8 * s).fill(c).stroke({ width: 1.2, color: INK });
      g.moveTo(0, -7 * s).lineTo(0, 8 * s).stroke({ width: 1, color: INK, alpha: 0.6 });
    } else if (kind === "crumb") {
      g.poly([0, 0, 3 * s, -1 * s, 4 * s, 2 * s, 1 * s, 3 * s]).fill(0xe9b872).stroke({ width: 1, color: INK });
    } else if (kind === "z") {
      const z = 5 * s;
      g.moveTo(-z, -z).lineTo(z, -z).lineTo(-z, z).lineTo(z, z).stroke({ width: 2.2, color: INK, cap: "round", join: "round" });
    } else {
      g.circle(0, 0, 3.2 * s).fill(INK);
      g.moveTo(3 * s, 0).lineTo(3 * s, -10 * s).quadraticCurveTo(7 * s, -8 * s, 8 * s, -4 * s).stroke({ width: 1.8, color: INK, cap: "round" });
    }
    g.position.set(x, y);
    this.fx.addChild(g);
    const max = kind === "crumb" ? 0.9 : kind === "feather" ? 2.6 : 2.4;
    this.parts.push({ g, x, y, vx, vy, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 6, life: max, max, sway: Math.random() * 6, kind });
  }

  /** Confetti feathers on a solve (at most 60 particles). */
  confetti(fan = false) {
    if (reduced()) return;
    const { w } = this;
    for (let i = 0; i < 46; i++) this.spawn("feather", Math.random() * w, -10 - Math.random() * 40, (Math.random() - 0.5) * 60, 30 + Math.random() * 60);
    if (fan) {
      const p = this.polly;
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + (i - 4) * 0.28;
        this.spawn("feather", p.x, p.y - 60 * p.scale.y, Math.cos(a) * 160, Math.sin(a) * 160, FEATHER_COLS[i % 4]);
      }
    }
  }

  /** A few music notes (shanty trick). */
  hum(sec = 6) { this.noteT = reduced() ? 0 : sec; }

  squawk(m: Mark) { this.polly.squawk(m); }

  update(dt: number) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const calm = reduced();
    this.polly.calm = calm;
    this.polly.update(dt);
    if (!calm) for (const c of this.clouds) { c.g.x += c.speed * dt; if (c.g.x - c.w > this.w) c.g.x = -c.w; }
    // sleeping: Zzz floats up; humming: notes
    if (!calm && this.polly.asleep && this.polly.mood !== "sulking") {
      this.zT -= dt;
      if (this.zT <= 0) { this.zT = 1.4; const p = this.polly; this.spawn("z", p.x + 26 * p.scale.y, p.y - 90 * p.scale.y, 14, -22); }
    }
    if (this.noteT > 0) {
      this.noteT -= dt;
      this.zT -= dt;
      if (this.zT <= 0) { this.zT = 0.6; const p = this.polly; this.spawn("note", p.x + 30 * p.scale.y, p.y - 80 * p.scale.y, 10 + Math.random() * 20, -30); }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const q = this.parts[i]!;
      q.life -= dt;
      if (q.kind === "feather") { q.vy += 30 * dt; q.vx *= 0.98; q.vy = Math.min(q.vy, 60); q.x += Math.sin(this.t * 3 + q.sway) * 20 * dt; }
      else if (q.kind === "crumb") q.vy += 420 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
      q.g.position.set(q.x, q.y);
      q.g.rotation = q.kind === "z" || q.kind === "note" ? Math.sin(this.t * 2 + q.sway) * 0.2 : q.rot;
      q.g.alpha = Math.min(1, q.life / (q.max * 0.35));
      if (q.life <= 0 || q.y > this.h + 30) { q.g.destroy(); this.parts.splice(i, 1); }
    }
  }
}
