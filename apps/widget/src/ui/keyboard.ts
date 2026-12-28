/*
 * The big in-game keyboard (the system keyboard is never opened: there is no text field).
 * EN: QWERTY. DE: QWERTZ with Ä Ö Ü. Each key is tinted with the best mark the crew knows and
 * carries that mark's shape too (not colour only), and its label says it for screen readers.
 */
import type { Lang, Mark } from "@polly/sim";
import { ICON, markSvg } from "../art/svg";
import { t } from "../i18n";

const ROWS: Record<Lang, string[]> = {
  en: ["QWERTYUIOP", "ASDFGHJKL", "<ZXCVBNM>"],
  de: ["QWERTZUIOPÜ", "ASDFGHJKLÖÄ", "<YXCVBNM>"],
};

export class Keyboard {
  readonly el = document.createElement("div");
  private lang: Lang | null = null;
  private keys = new Map<string, HTMLButtonElement>();
  private feed: HTMLButtonElement | null = null;

  constructor(private onKey: (k: string) => void) {
    this.el.className = "kbd";
    this.el.setAttribute("role", "group");
    // A mouse click must not leave focus on a key: physical Enter / Space would click it again.
    this.el.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button[data-k]")) e.preventDefault();
    });
    this.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button[data-k]") as HTMLButtonElement | null;
      if (b && !b.disabled) this.onKey(b.dataset.k!);
    });
  }

  setLang(lang: Lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    this.keys.clear();
    this.el.setAttribute("aria-label", t("kbd.label"));
    this.el.dataset.lang = lang;
    this.el.innerHTML = ROWS[lang].map((row) => `<div class="krow">${[...row].map((k) => {
      if (k === "<") return `<button type="button" class="key wide del" data-k="DEL" aria-label="${t("key.del")}">${ICON.del}</button>`;
      if (k === ">") return `<button type="button" class="key wide feed" data-k="ENTER">${t("key.feed")}</button>`;
      return `<button type="button" class="key" data-k="${k}" aria-label="${k}"><b>${k}</b><i></i></button>`;
    }).join("")}</div>`).join("");
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("button[data-k]")) {
      if (b.dataset.k === "ENTER") this.feed = b;
      else if (b.dataset.k !== "DEL") { this.keys.set(b.dataset.k!, b); b.disabled = this.done; }
    }
  }

  /** Re-label after a UI language change. */
  relabel() {
    const l = this.lang;
    this.lang = null;
    if (l) this.setLang(l);
  }

  setTints(tints: ReadonlyMap<string, Mark>) {
    for (const [k, b] of this.keys) {
      const m = tints.get(k);
      const cur = b.dataset.mark ?? "";
      if ((m ?? "") === cur) continue;
      b.dataset.mark = m ?? "";
      b.className = `key${m ? ` k-${m}` : ""}`;
      b.querySelector("i")!.innerHTML = m ? markSvg(m, "kmark") : "";
      b.setAttribute("aria-label", m ? t("key.aria", { k, mark: t(`mark.${m}`) }) : k);
    }
  }

  /**
   * canFeed: five letters typed; dim: no cracker right now (still tappable, so Polly can explain why);
   * done: the day (or practice word) is over, so the letter keys are switched off.
   */
  setState(o: { canFeed: boolean; locked: boolean; dim?: boolean; done?: boolean }) {
    const done = !!o.done;
    if (done !== this.done) {
      this.done = done;
      for (const b of this.keys.values()) b.disabled = done;
    }
    if (this.feed) {
      this.feed.disabled = !o.canFeed;
      this.feed.classList.toggle("ready", o.canFeed && !o.dim);
      this.feed.classList.toggle("dim", !!o.dim);
    }
    this.el.classList.toggle("locked", o.locked);
    this.el.classList.toggle("done", done);
  }
  private done = false;

  /** Press feedback for a physical key press. */
  flash(k: string) {
    const b = k === "ENTER" ? this.feed : k === "DEL" ? this.el.querySelector<HTMLButtonElement>(".del") : this.keys.get(k);
    if (!b) return;
    b.classList.remove("pressed");
    void b.offsetWidth;
    b.classList.add("pressed");
  }
}
