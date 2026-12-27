/**
 * Make the game bigger, in whatever way the host allows (most direct first):
 *
 *  1. "native": the browser Fullscreen API. Works when the page is top level, or when the
 *     embedding iframe allows it. Element Web/Desktop create the widget iframe with
 *     `allowFullscreen = true` (element-web AppTile.tsx), so this is the normal case there.
 *  2. "layout": Element's room widget layout `io.element.widgets.layout` (state, key ""): putting
 *     this widget into the "center" container maximises it. Only where the iframe may not go full
 *     screen (e.g. Element Web on an iPhone), only in Element (clientId io.element.web or unknown),
 *     only with the capability approved. It is room state: it changes the layout for everyone in
 *     the room and needs the power level for state events (state_default, usually moderators).
 *  3. "tip": explain how this client makes widgets bigger (Element: pin, then ⤢; Marcade Player
 *     and Element X already show the widget full window).
 */
import { LAYOUT, layoutCapable, type Room } from "../net/room";

export type FsMode = "native" | "layout" | "tip";
export type Host = "element" | "player" | "android" | "local" | "other";

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = document as FsDoc;
const fsEnabled = () => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
const fsElement = () => doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
const LAYOUT_CAP = `org.matrix.msc2762.send.state_event:${LAYOUT}#`;
const PREV_KEY = "polly.layout.prev";

interface LayoutContent { widgets?: Record<string, { container?: string; [k: string]: unknown }>; [k: string]: unknown }

export type FsResult = { ok: true; msg?: string } | { ok: false; reason: "forbidden" | "denied" | "error"; msg: string };

export class Fullscreen {
  readonly host: Host;
  private layout: LayoutContent | null = null;
  private subs = new Set<() => void>();

  constructor(private room: Room) {
    const c = room.clientId;
    this.host = room.mode === "local" ? "local"
      : c === "io.element.marcade" ? "player"
      : c.startsWith("io.element.android") ? "android"
      : c === "" || c === "io.element.web" || c.startsWith("io.element.") ? "element"
      : "other";
    const fire = () => this.subs.forEach((f) => f());
    document.addEventListener("fullscreenchange", fire);
    document.addEventListener("webkitfullscreenchange", fire);
    room.onEvent((e) => {
      if (e.type === LAYOUT && (e.state_key ?? "") === "") { this.layout = e.content as LayoutContent; fire(); }
    });
    if (this.layoutAllowed()) {
      void room.ready.then(async (ok) => {
        if (!ok) return;
        try {
          const cur = (await room.readState(LAYOUT, "")).find((e) => (e.state_key ?? "") === "");
          if (cur) { this.layout = cur.content as LayoutContent; fire(); }
        } catch { /* no read permission: we learn the layout when we set it */ }
      });
    }
  }

  onChange(f: () => void) { this.subs.add(f); return () => this.subs.delete(f); }

  private layoutAllowed() {
    return this.room.mode === "matrix" && !!this.room.widgetId && layoutCapable(this.room.clientId);
  }

  /** Which way a press of the button goes right now. */
  mode(): FsMode {
    if (fsEnabled()) return "native";
    if (this.layoutAllowed()) {
      // only once the user approved it (Element asks on first load)
      if (!this.room.has || this.room.has(LAYOUT_CAP)) return "layout";
    }
    return "tip";
  }

  /** On = full screen (native) or this widget in Element's center container (layout). */
  isOn(): boolean {
    if (fsElement()) return true;
    return this.layout?.widgets?.[this.room.widgetId]?.container === "center";
  }

  async toggleNative(): Promise<FsResult> {
    try {
      if (fsElement()) {
        await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.());
      } else {
        const el = document.documentElement as FsEl;
        await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.());
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: "error", msg: String(e) };
    }
  }

  /** Put this widget into Element's "center" container, or back to where it was. */
  async toggleLayout(): Promise<FsResult> {
    const id = this.room.widgetId;
    let cur = this.layout;
    if (!cur) {
      try { cur = (await this.room.readState(LAYOUT, "")).find((e) => (e.state_key ?? "") === "")?.content as LayoutContent ?? null; }
      catch { cur = null; }
    }
    const widgets = { ...(cur?.widgets ?? {}) };
    const on = widgets[id]?.container === "center";
    if (on) {
      widgets[id] = { ...widgets[id], container: localStorage.getItem(PREV_KEY) || "top" };
    } else {
      const prev = widgets[id]?.container;
      localStorage.setItem(PREV_KEY, prev && prev !== "center" ? prev : "top");
      // Element allows one centered widget; like its own maximise button, the others go right
      for (const [k, v] of Object.entries(widgets)) if (k !== id && (v.container === "center" || v.container === "top")) widgets[k] = { ...v, container: "right" };
      widgets[id] = { ...widgets[id], container: "center" };
    }
    const next = { ...(cur ?? {}), widgets };
    try {
      await this.room.sendState(LAYOUT, "", next);
      this.layout = next;
      this.subs.forEach((f) => f());
      return { ok: true };
    } catch (e) {
      const s = `${String(e)} ${JSON.stringify((e as { data?: unknown }).data ?? "")}`;
      if (/M_FORBIDDEN|403|power level|not allowed to send/i.test(s)) return { ok: false, reason: "forbidden", msg: s };
      if (/Cannot send state|capabilit/i.test(s)) return { ok: false, reason: "denied", msg: s };
      return { ok: false, reason: "error", msg: s };
    }
  }

  /** Whether "open in a new tab" makes sense: only offline (local) and only when embedded. */
  canOpenTab() { return this.room.mode === "local" && window.parent !== window; }
}
