/**
 * m.room.power_levels (read only by default): may this user send a given state event?
 * Lets the store pick state or the timeline fallback for the ledger up front, instead of a 403
 * on the first save of every session.
 */
export type PowerLevels = Record<string, unknown>;

const int = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);

export function userLevel(pl: PowerLevels, uid: string): number {
  const users = (pl.users && typeof pl.users === "object" ? pl.users : {}) as Record<string, unknown>;
  return int(users[uid], int(pl.users_default, 0));
}

/** Level needed to send a state event of `type` (spec default for state_default is 50). */
export function stateLevel(pl: PowerLevels, type: string): number {
  const events = (pl.events && typeof pl.events === "object" ? pl.events : {}) as Record<string, unknown>;
  return int(events[type], int(pl.state_default, 50));
}

/** null = unknown (no power levels read): try and see. */
export function canSendState(pl: PowerLevels | null, uid: string, type: string): boolean | null {
  if (!pl) return null;
  return userLevel(pl, uid) >= stateLevel(pl, type);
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
