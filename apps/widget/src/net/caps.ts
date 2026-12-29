/*
 * The one list of event types and capabilities (GAME.md §6.1, §6.5). The room requests exactly
 * this list at module load, CAPABILITIES.md documents it, and a unit test keeps the two in sync.
 * Every new entry means a new consent dialog for returning players: think twice.
 */
export const NS = "io.pollys_secret_word";
export const EV = {
  config: `${NS}.config`,
  ledger: `${NS}.ledger`,
  guess: `${NS}.guess`,
  pass: `${NS}.pass`,
  perch: `${NS}.perch`,
  hello: `${NS}.hello`,
  digest: `${NS}.digest`,
} as const;
export type EvType = (typeof EV)[keyof typeof EV];

export const POWER = "m.room.power_levels";
export const MEMBER = "m.room.member";
/** Read only: room version 12 creators (sender + additional_creators) have the top power level. */
export const CREATE = "m.room.create";
/** Element's room widget layout (containers top/right/center; "center" = maximised). */
export const LAYOUT = "io.element.widgets.layout";
export const REQUIRES_CLIENT = "io.element.requires_client";

/** Timeline types (send + receive). The ledger is here too: the fallback when state is blocked. */
export const TIMELINE_TYPES: readonly string[] = [EV.guess, EV.pass, EV.perch, EV.hello, EV.digest, EV.ledger];
/** State types this widget writes (each player only their own ledger; config by whoever may). */
export const STATE_TYPES: readonly string[] = [EV.config, EV.ledger];

/** Element's layout event only means something in Element Web/Desktop (or an unknown client). */
export const layoutCapable = (clientId: string) => clientId === "" || clientId === "io.element.web";

const st = (dir: "send" | "receive", type: string, key?: string) =>
  `org.matrix.msc2762.${dir}.state_event:${type}${key === undefined ? "" : `#${key}`}`;
const ev = (dir: "send" | "receive", type: string) => `org.matrix.msc2762.${dir}.event:${type}`;

/** Every capability string the widget asks for, in request order. */
export function capabilitiesFor(clientId: string): string[] {
  const out = [REQUIRES_CLIENT];
  for (const t of STATE_TYPES) out.push(st("send", t), st("receive", t));
  out.push(st("receive", MEMBER), st("receive", POWER, ""), st("receive", CREATE, ""));
  for (const t of TIMELINE_TYPES) out.push(ev("send", t), ev("receive", t));
  if (layoutCapable(clientId)) out.push(st("send", LAYOUT, ""), st("receive", LAYOUT, ""));
  return out;
}

/** Things this widget must never ask for (checked by a test). */
export const FORBIDDEN = ["m.room.message", "m.room.encrypted", "*"];
