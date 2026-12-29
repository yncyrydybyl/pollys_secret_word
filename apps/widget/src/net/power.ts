/**
 * m.room.power_levels (read only by default): may this user send a given state event?
 * Lets the store pick state or the timeline fallback for the ledger up front, instead of a 403
 * on the first save of every session.
 */
export type PowerLevels = Record<string, unknown>;

const int = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);

/**
 * Room creators from m.room.create. Since room version 12 (MSC4289) the sender of m.room.create
 * and every id in `content.additional_creators` outrank everybody and are not listed in
 * power_levels.users. Older rooms keep the creator in power_levels, so they get an empty set.
 */
export function creatorsOf(create: { sender: string; content: Record<string, unknown> } | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!create || !creatorsPrivileged(create.content.room_version)) return out;
  if (create.sender) out.add(create.sender);
  const extra = create.content.additional_creators;
  if (Array.isArray(extra)) for (const u of extra) if (typeof u === "string" && u) out.add(u);
  return out;
}

/** Room versions with privileged creators: 12 and later, and the MSC4289 test versions ("org.matrix.hydra.11"). */
export function creatorsPrivileged(v: unknown): boolean {
  if (typeof v !== "string") return false;
  if (/^\d+$/.test(v)) return Number(v) >= 12;
  return /hydra/i.test(v);
}

export function userLevel(pl: PowerLevels, uid: string, creators?: ReadonlySet<string>): number {
  if (creators?.has(uid)) return Infinity;
  const users = (pl.users && typeof pl.users === "object" ? pl.users : {}) as Record<string, unknown>;
  return int(users[uid], int(pl.users_default, 0));
}

/** Level needed to send a state event of `type` (spec default for state_default is 50). */
export function stateLevel(pl: PowerLevels, type: string): number {
  const events = (pl.events && typeof pl.events === "object" ? pl.events : {}) as Record<string, unknown>;
  return int(events[type], int(pl.state_default, 50));
}

/** null = unknown (no power levels read): try and see. */
export function canSendState(pl: PowerLevels | null, uid: string, type: string, creators?: ReadonlySet<string>): boolean | null {
  if (creators?.has(uid)) return true;
  if (!pl) return null;
  return userLevel(pl, uid, creators) >= stateLevel(pl, type);
}

/**
 * The new power levels content that lets every member (level 0) save `type` as state, or null
 * when that is already the case. Only offered to users who may change the power levels.
 */
export function openStateFor(pl: PowerLevels, type: string): PowerLevels | null {
  if (stateLevel(pl, type) <= 0) return null;
  const events = (pl.events && typeof pl.events === "object" ? pl.events : {}) as Record<string, unknown>;
  return { ...pl, events: { ...events, [type]: 0 } };
}
