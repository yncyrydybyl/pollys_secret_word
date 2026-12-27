/*
 * Motion settings: the system "reduce motion" switch (live) or the in-game "Calm motion" toggle.
 * With either on: no idle life, no particles, tweens of 60 ms or less; squawks still play.
 */
const KEY = "polly.calm";
const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let calm = (() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } })();
const subs = new Set<() => void>();
const apply = () => {
  if (typeof document !== "undefined") document.documentElement.classList.toggle("calm", reduced());
  subs.forEach((f) => f());
};
mq?.addEventListener?.("change", apply);

export const reduced = () => calm || !!mq?.matches;
export const calmChosen = () => calm;
export function setCalm(on: boolean) {
  calm = on;
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* blocked */ }
  apply();
}
export const onMotion = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
export const initMotion = () => apply();

/** Duration of a UI beat: the squawk of one letter. */
export const squawkStep = () => (reduced() ? 300 : 380);

/** A damped spring (critically under-damped: one soft overshoot), stepped in two half-steps. */
export class Spring {
  v = 0;
  constructor(public x = 0, public target = 0, public k = 380, public zeta = 0.3) {}
  step(dt: number) {
    const c = 2 * this.zeta * Math.sqrt(this.k);
    for (let i = 0; i < 2; i++) {
      const h = dt / 2;
      const a = -this.k * (this.x - this.target) - c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  }
  kick(v: number) { this.v += v; }
  snap(x: number) { this.x = this.target = x; this.v = 0; }
}
