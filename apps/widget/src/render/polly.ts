/*
 * Polly, drawn in code with Pixi Graphics: a round, chunky parrot (coral body, sunflower wing tips,
 * teal-blue tail, big white eye, a separate beak whose jaw opens per letter, crest feathers that
 * ruffle). One ink weight in a 100-unit design space (outline 3.6, detail 2.2), like Sorting Socks.
 *
 * Origin = where her feet grip the perch; she faces +x. Every motion is a damped spring on top of
 * a pose, so anything can be interrupted. Tricks (hat, eyepatch, bow tie, telescope) are layers.
 */
import { Container, Graphics } from "pixi.js";
import type { Mark, Mood, Trick } from "@polly/sim";
import { Spring } from "../motion";

const INK = 0x1d1a24;
const O = 3.6; // outline
const D = 2.2; // detail
const CORAL = 0xef6b5b, CORAL_DARK = 0xd94f45, BELLY = 0xff9f86, SUN = 0xffc93c, TEAL = 0x1f9e95, BLUE = 0x3d7fd1;
const BEAK = 0xffd56b, JAW = 0xe8b54a, CHEEK = 0xff8fa6, CREST = 0xe0453a;
const ink = (w = O) => ({ width: w, color: INK, join: "round" as const, cap: "round" as const });

export type TrickId = Trick["id"];

export class Polly extends Container {
  readonly rig = new Container();
  private tail = new Graphics();
  private body = new Graphics();
  private wing = new Container();
  private feet = new Graphics();
  readonly head = new Container();
  private headG = new Graphics();
  private crest = new Container();
  private eye = new Container();
  private lid = new Graphics();
  private cheek = new Graphics();
  private beak = new Graphics();
  private jaw = new Container();
  private hat = new Graphics();
  private patch = new Graphics();
  private bow = new Graphics();
  private scope = new Container();
  private cloud = new Graphics();

  // springs: squash/stretch, hop height, head tilt, jaw, crest, lean, cheek puff, wing flap, tail wag
  readonly sq = new Spring(0, 0, 380, 0.3);
  readonly hopY = new Spring(0, 0, 260, 0.45);
  readonly tilt = new Spring(0, 0, 260, 0.32);
  readonly jawS = new Spring(0, 0, 520, 0.4);
  readonly crestS = new Spring(0, 0, 300, 0.3);
  readonly lean = new Spring(0, 0, 200, 0.35);
  readonly puff = new Spring(0, 0, 420, 0.35);
  readonly flap = new Spring(0, 0, 340, 0.25);
  readonly wag = new Spring(0, 0, 180, 0.2);

  mood: Mood = "idle";
  private tricks = new Set<TrickId>();
  private side = 1;
  private t = 0;
  private nextBlink = 2;
  private blinkT = -1;
  private nextFidget = 5;
  private danceT = 0;
  private wobbleT = 0;
  private scopeT = 0;
  calm = false;
  asleep = false;
  /** Called for feather puffs / crumbs (scene emits particles at Polly-local coordinates). */
  onPuff: (kind: "feather" | "crumb", x: number, y: number) => void = () => undefined;

  constructor() {
    super();
    this.addChild(this.rig);
    this.drawTail();
    this.drawBody();
    this.drawWing();
    this.drawFeet();
    this.drawHead();
    this.drawTricks();
    this.drawCloud();
    this.rig.addChild(this.tail, this.body, this.bow, this.wing, this.scope, this.head);
    this.addChild(this.feet, this.cloud);
    this.tail.position.set(-12, -22);
    this.wing.position.set(-4, -50);
    this.head.position.set(8, -64);
    this.scope.position.set(16, -34);
    this.cloud.position.set(-4, -122);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.hitArea = { contains: (x: number, y: number) => x > -40 && x < 46 && y > -110 && y < 6 };
    this.applyLayers();
  }

  // ---------------------------------------------------------------- drawing

  private drawTail() {
    const g = this.tail;
    const feather = (dx: number, len: number, col: number) =>
      g.moveTo(0, 0).quadraticCurveTo(dx - 10, len * 0.5, dx - 6, len).quadraticCurveTo(dx + 4, len * 0.92, dx + 8, len * 0.4).quadraticCurveTo(6, 10, 0, 0).fill(col).stroke(ink());
    feather(-14, 46, BLUE);
    feather(-6, 54, TEAL);
    feather(2, 44, BLUE);
  }

  private drawBody() {
    const g = this.body;
    g.ellipse(0, -34, 25, 31).fill(CORAL).stroke(ink());
    g.ellipse(6, -26, 14, 19).fill(BELLY);
    g.moveTo(-2, -18).quadraticCurveTo(6, -14, 14, -18).stroke(ink(D));
    g.moveTo(2, -28).quadraticCurveTo(9, -25, 16, -29).stroke({ ...ink(D), alpha: 0.5 });
  }

  private drawWing() {
    const tips = new Graphics();
    tips.moveTo(-12, 34).quadraticCurveTo(-16, 54, -8, 54).quadraticCurveTo(-5, 60, 0, 53).quadraticCurveTo(6, 56, 5, 40).closePath().fill(SUN).stroke(ink());
    const w = new Graphics();
    w.moveTo(0, 0).bezierCurveTo(-16, 6, -20, 30, -12, 42).bezierCurveTo(-6, 48, 3, 46, 5, 40).bezierCurveTo(9, 26, 8, 8, 0, 0).fill(CORAL_DARK).stroke(ink());
    w.moveTo(-8, 18).quadraticCurveTo(-4, 26, -6, 34).stroke({ ...ink(D), alpha: 0.6 });
    this.wing.addChild(tips, w);
  }

  private drawFeet() {
    const g = this.feet;
    for (const x of [-8, 7]) {
      g.roundRect(x - 2.5, -9, 5, 7, 2).fill(0xc98f7a).stroke(ink(D));
      for (const dx of [-4, 0, 4]) g.moveTo(x + dx * 0.6, -2).quadraticCurveTo(x + dx, 2, x + dx * 1.2, 5).stroke(ink(D + 0.6));
    }
  }

  private drawHead() {
    const h = this.head;
    // crest behind the head
    const cr = this.crest;
    cr.position.set(-6, -15);
    [[-0.7, 22], [-0.3, 27], [0.1, 22]].forEach(([rot, len]) => {
      const f = new Graphics();
      f.moveTo(0, 0).quadraticCurveTo(-6, -len! * 0.6, 2, -len!).quadraticCurveTo(8, -len! * 0.5, 6, 0).closePath().fill(CREST).stroke(ink());
      f.moveTo(1, -len! * 0.72).quadraticCurveTo(3, -len!, 2, -len!).stroke({ width: 5, color: SUN, cap: "round" });
      f.rotation = rot!;
      cr.addChild(f);
    });
    this.headG.circle(0, 0, 19).fill(CORAL).stroke(ink());
    // the back-of-head swirl (shown when she turns her back to sulk)
    // eye
    const white = new Graphics().circle(0, 0, 7.4).fill(0xffffff).stroke(ink(D));
    const pupil = new Graphics().circle(1.6, 0.4, 3.5).fill(INK).circle(3, -1.8, 1.3).fill(0xffffff);
    this.eye.addChild(white, pupil);
    this.eye.position.set(6, -4);
    this.lid.moveTo(-6, -3).quadraticCurveTo(0, 3, 6, -3).stroke(ink(D + 0.4));
    this.lid.position.set(6, -3);
    this.cheek.circle(0, 0, 4.6).fill({ color: CHEEK, alpha: 0.6 });
    this.cheek.position.set(-2, 7);
    // beak: upper part fixed, jaw on a hinge
    this.beak.moveTo(13, -9).bezierCurveTo(26, -11, 34, 0, 30, 12).bezierCurveTo(28, 17, 23, 16, 23, 11).bezierCurveTo(25, 4, 21, 0, 13, 2).closePath().fill(BEAK).stroke(ink());
    this.beak.moveTo(17, -6).quadraticCurveTo(22, -6, 25, -2).stroke({ ...ink(D), alpha: 0.45 });
    const jawG = new Graphics();
    jawG.moveTo(-2, 0).bezierCurveTo(6, -1, 12, 3, 9, 9).bezierCurveTo(5, 12, -1, 10, -3, 5).closePath().fill(JAW).stroke(ink());
    this.jaw.addChild(jawG);
    this.jaw.position.set(14, 3);
    h.addChild(this.crest, this.headG, this.cheek, this.jaw, this.beak, this.eye, this.lid, this.patch, this.hat);
  }

  private drawTricks() {
    // captain's hat: a navy two-corner hat with a gold band and a little star
    const hat = this.hat;
    hat.moveTo(-24, -10).quadraticCurveTo(-4, -40, 22, -12).quadraticCurveTo(26, -6, 18, -6).quadraticCurveTo(-2, -16, -20, -5).quadraticCurveTo(-28, -5, -24, -10).closePath().fill(0x2d3a6b).stroke(ink());
    hat.moveTo(-18, -9).quadraticCurveTo(-2, -20, 17, -9).stroke({ width: 3.4, color: SUN, cap: "round" });
    hat.star(-1, -22, 5, 4.2, 2, 0).fill(SUN).stroke(ink(D * 0.8));
    // eyepatch over the visible eye, strap round the head
    const p = this.patch;
    p.moveTo(-17, -10).quadraticCurveTo(0, -18, 18, -2).stroke(ink(2.6));
    p.ellipse(6, -4, 7.6, 6.8).fill(INK);
    // bow tie at the neck
    const b = this.bow;
    b.position.set(10, -48);
    b.poly([0, 0, -11, -6, -11, 6]).fill(0x8e5cc4).stroke(ink(D));
    b.poly([0, 0, 11, -6, 11, 6]).fill(0x8e5cc4).stroke(ink(D));
    b.circle(0, 0, 3).fill(0xb48be0).stroke(ink(D));
    // tiny brass telescope tucked under the wing
    const tube = new Graphics();
    tube.roundRect(-4, -4, 26, 8, 3).fill(0xc9a24a).stroke(ink(D));
    tube.roundRect(18, -5.5, 8, 11, 3).fill(0xe0bd62).stroke(ink(D));
    tube.moveTo(6, -4).lineTo(6, 4).stroke(ink(1.6));
    this.scope.addChild(tube);
    this.scope.rotation = -0.35;
  }

  private drawCloud() {
    const g = this.cloud;
    g.moveTo(-18, 6).quadraticCurveTo(-26, 6, -24, -2).quadraticCurveTo(-22, -10, -12, -8).quadraticCurveTo(-8, -18, 2, -16)
      .quadraticCurveTo(12, -18, 14, -8).quadraticCurveTo(24, -8, 22, 2).quadraticCurveTo(22, 6, 14, 6).closePath().fill(0xb9bec8).stroke(ink(D));
    for (const x of [-10, 0, 10]) g.moveTo(x, 10).lineTo(x - 2, 16).stroke({ width: 2, color: 0x7f8fa6, cap: "round" });
    g.visible = false;
  }

  // ---------------------------------------------------------------- state

  setTricks(list: readonly TrickId[]) {
    this.tricks = new Set(list);
    this.applyLayers();
  }
  has(t: TrickId) { return this.tricks.has(t); }

  setMood(m: Mood, asleep = false) {
    this.mood = m;
    this.asleep = asleep || m === "sleepy";
    this.applyLayers();
  }

  private applyLayers() {
    const back = this.mood === "sulking";
    this.hat.visible = this.tricks.has("hat");
    this.crest.visible = true;
    this.crest.alpha = this.hat.visible ? 0.0 : 1;
    this.patch.visible = this.tricks.has("eyepatch") && !back;
    this.bow.visible = this.tricks.has("bowtie") && !back;
    this.scope.visible = this.tricks.has("telescope") && !back;
    this.eye.visible = !back && !this.asleep && !this.patch.visible;
    this.lid.visible = !back && this.asleep && !this.patch.visible;
    this.cheek.visible = !back;
    this.beak.visible = this.jaw.visible = !back;
    this.cloud.visible = back;
    // turned away: show her back, feathers fluffed
    this.rig.scale.x = back ? -1 : 1;
    this.scale.x = Math.abs(this.scale.x) * this.side;
  }

  /** Eyepatch trick: she swaps eyes (turns round) when tapped. */
  swapSide() {
    this.side = -this.side;
    this.scale.x = Math.abs(this.scale.x) * this.side;
    this.hop(0.6);
  }

  setSize(s: number) {
    this.scale.set(s * this.side, s);
  }

  // ---------------------------------------------------------------- actions

  hop(power = 1) {
    if (this.calm) { this.sq.kick(-1.2 * power); return; }
    this.sq.x = 0.14 * power;
    this.hopY.kick(-260 * power);
    this.sq.kick(-3 * power);
  }

  /** Head tilt toward the slate while someone types. */
  listen() {
    if (this.mood === "sulking") return;
    this.tilt.target = 0.22;
    this.crestS.target = 0.1;
    if (!this.calm) this.tilt.kick(0.8);
  }
  relax() { this.tilt.target = 0; this.crestS.target = 0; }

  /** One squawked letter. */
  squawk(m: Mark) {
    if (this.mood === "sulking") { this.puff.kick(3); return; }
    if (m === "crisp") {
      this.jawS.x = 0.65; this.jawS.kick(2);
      this.crestS.target = 0; this.crestS.kick(-7);
      this.sq.kick(-2.4);
      if (!this.calm) { this.onPuff("feather", 4, -96); this.flap.kick(5); }
    } else if (m === "wobbly") {
      this.jawS.x = 0.45;
      this.wobbleT = 0.45;
      this.sq.kick(-1.2);
    } else {
      this.jawS.x = 0.15;
      this.puff.x = 0.45; this.puff.kick(2);
      this.sq.kick(1.4);
      if (!this.calm) this.onPuff("crumb", 32, -58);
    }
  }

  /** "Never heard of it": a slow head tilt. */
  puzzled() {
    this.tilt.target = -0.35;
    this.tilt.kick(-1);
    setTimeout(() => { this.tilt.target = 0; }, 900);
  }

  dance(sec = 2.4) {
    this.danceT = this.calm ? 0 : sec;
    this.hop(1.1);
    this.crestS.kick(-8);
  }

  /** Bow tie trick: a little bow on a solve. */
  bowDown() {
    this.lean.target = 0.5;
    setTimeout(() => { this.lean.target = 0; }, 650);
  }

  // ---------------------------------------------------------------- frame

  update(dt: number) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const idle = !this.calm;
    // dance: hops on the beat, swaying, flapping
    if (this.danceT > 0) {
      const before = this.danceT;
      this.danceT -= dt;
      const beat = 0.4;
      if (Math.floor(before / beat) !== Math.floor(this.danceT / beat) && this.danceT > 0) {
        this.hop(0.7);
        this.flap.kick(9);
        this.lean.target = Math.floor(this.danceT / beat) % 2 ? 0.2 : -0.2;
      }
      if (this.danceT <= 0) this.lean.target = 0;
    }
    if (this.wobbleT > 0) {
      this.wobbleT -= dt;
      this.tilt.x = this.tilt.target + Math.sin(this.t * 40) * 0.16 * Math.max(0, this.wobbleT / 0.45);
    }
    // idle life: blinks about every 4 s, a head tilt or tail wag now and then, a rare preen
    if (idle && !this.asleep) {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) { this.blinkT = 0.14; this.nextBlink = 2.5 + ((this.t * 7919) % 3); }
      this.nextFidget -= dt;
      if (this.nextFidget <= 0 && this.danceT <= 0) {
        const r = (this.t * 104729) % 1;
        if (this.mood === "sulking") this.puff.kick(1.5);
        else if (r < 0.35) { this.tilt.kick(r < 0.17 ? 2.2 : -2.2); }
        else if (r < 0.6) this.wag.kick(6);
        else if (r < 0.8) this.crestS.kick(-4);
        else if (this.tricks.has("telescope")) this.scopeT = 2.2;
        else { this.flap.kick(4); this.tilt.kick(-1.5); }
        this.nextFidget = 3.5 + ((this.t * 31) % 4);
      }
    }
    if (this.blinkT > 0) this.blinkT -= dt;
    if (this.scopeT > 0) this.scopeT -= dt;
    // springs
    for (const s of [this.sq, this.hopY, this.tilt, this.jawS, this.crestS, this.lean, this.puff, this.flap, this.wag]) s.step(dt);
    if (this.hopY.x > 0) { this.hopY.x = 0; if (this.hopY.v > 0) { this.sq.kick(2.5 * Math.min(1, this.hopY.v / 200)); this.hopY.v = 0; } }
    this.jawS.target = 0;
    this.puff.target = 0;
    // apply
    const breathe = idle ? Math.sin(this.t * 2.2) * 0.012 : 0;
    const sq = Math.max(-0.25, Math.min(0.25, this.sq.x));
    const fluff = this.mood === "sulking" ? 0.06 : 0;
    this.rig.scale.y = 1 - sq + breathe + fluff;
    this.rig.scale.x = (this.mood === "sulking" ? -1 : 1) * (1 + sq * 0.8 + fluff);
    this.rig.y = this.hopY.x;
    this.rig.rotation = this.lean.x;
    this.feet.y = Math.min(0, this.hopY.x * 0.15);
    this.head.rotation = this.tilt.x + (this.mood === "sleepy" ? 0.25 : 0);
    this.jaw.rotation = Math.max(0, this.jawS.x);
    this.crest.rotation = this.crestS.x * 0.06;
    this.crest.scale.y = 1 + Math.max(-0.3, Math.min(0.4, -this.crestS.x * 0.04));
    this.cheek.scale.set(1 + Math.max(0, this.puff.x) * 1.4);
    this.wing.rotation = this.flap.x * 0.05;
    this.tail.rotation = this.wag.x * 0.04 + (idle ? Math.sin(this.t * 1.3) * 0.03 : 0);
    this.eye.scale.y = this.blinkT > 0 ? 0.12 : 1;
    this.scope.rotation = this.scopeT > 0 ? -1.2 : -0.35;
    this.scope.position.set(this.scopeT > 0 ? 22 : 16, this.scopeT > 0 ? -60 : -34);
    this.cloud.y = -122 + (idle ? Math.sin(this.t * 1.6) * 2 : 0);
  }
}
