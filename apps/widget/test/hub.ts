/*
 * A tiny in-memory homeserver for room-layer tests: it stamps events with an id and the server
 * time (Date.now(), under vitest fake timers), and delivers them to every client only when the
 * test calls deliver(), so races and slow E2EE delivery can be staged exactly.
 */
import type { Room, RoomEvent } from "../src/net/room";

export class Hub {
  log: RoomEvent[] = [];
  state = new Map<string, RoomEvent>();
  clients: FakeRoom[] = [];
  private n = 0;
  queue: { to: FakeRoom; e: RoomEvent }[] = [];
  /** Event types a client cannot read back from the timeline (Element's short loaded timeline). */
  hideTimelineFrom = new Set<FakeRoom>();
  /** Senders whose state events are refused (power level too low). */
  forbidState = new Set<string>();
  /** Answer readState like next.marcade.app: every state event ever sent for the type, newest first (old ones included). */
  stateHistory = false;

  stamp(sender: string, type: string, content: Record<string, unknown>, stateKey?: string, ts = Date.now()): RoomEvent {
    const e: RoomEvent = { type, sender, content, event_id: `$ev${String(++this.n).padStart(4, "0")}`, ts, ...(stateKey !== undefined ? { state_key: stateKey } : {}) };
    this.log.push(e);
    if (stateKey !== undefined) this.state.set(`${type}|${stateKey}`, e);
    for (const c of this.clients) this.queue.push({ to: c, e });
    return e;
  }

  /** Delivers queued events (optionally only to some clients, optionally in reverse order). */
  deliver(only?: FakeRoom[], reverse = false) {
    const take = this.queue.filter((q) => !only || only.includes(q.to));
    this.queue = this.queue.filter((q) => !take.includes(q));
    if (reverse) take.reverse();
    for (const q of take) q.to.push(q.e);
  }
}

export class FakeRoom implements Room {
  readonly mode = "matrix" as const;
  readonly widgetId = "w1";
  readonly clientId = "io.element.web";
  readonly roomId = "!crew:example.org";
  myName: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  sent: { type: string; content: Record<string, unknown>; state_key?: string }[] = [];
  marcadeCalls: [string, unknown][] = [];
  failSend = false;
  private subs: ((e: RoomEvent) => void)[] = [];

  constructor(private hub: Hub, readonly me: string, name: string) {
    this.myName = name;
    this.names.set(me, name);
    hub.clients.push(this);
  }

  push(e: RoomEvent) { this.subs.forEach((f) => f(e)); }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
  async readState(type: string, stateKey?: string) {
    if (this.hub.stateHistory) return this.hub.log.filter((e) => e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)).slice().reverse();
    return [...this.hub.state.values()].filter((e) => e.type === type && (stateKey === undefined || e.state_key === stateKey));
  }
  async readTimeline(type: string, limit: number) {
    if (this.hub.hideTimelineFrom.has(this)) return [];
    return this.hub.log.filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse();
  }
  async sendState(type: string, key: string, content: object) {
    if (this.failSend || this.hub.forbidState.has(this.me)) throw new Error("M_FORBIDDEN");
    this.sent.push({ type, content: content as Record<string, unknown>, state_key: key });
    this.hub.stamp(this.me, type, { ...content } as Record<string, unknown>, key);
  }
  async send(type: string, content: object) {
    if (this.failSend) throw new Error("offline");
    this.sent.push({ type, content: content as Record<string, unknown> });
    const e = this.hub.stamp(this.me, type, { ...content } as Record<string, unknown>);
    return { event_id: e.event_id };
  }
  marcade = async (action: string, data: object) => {
    this.marcadeCalls.push([action, data]);
    throw new Error("unknown action");
  };
}

/** A Map-backed KV per client (localStorage stand-in). */
export const kv = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
