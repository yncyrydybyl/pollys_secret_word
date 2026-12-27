/**
 * Medals and progress for the Marcade app (marcade-cabinet docs/specs/marcade-app.md § Medals): the game tells the
 * host through two widget API actions, the host keeps them on the player's profile. Other hosts (Element Web, the
 * browser) do not know the actions; their refusal is ignored, nothing changes for the game.
 *
 *   fromWidget io.marcade.medal    {id, name, icon}   → {earned: true when new}
 *   fromWidget io.marcade.progress {stars, level}     → {changed}
 *
 * Which medals a player has earned is decided by the pure `earnedMedals` in @polly/sim (GAME.md §7).
 */
import { MEDALS, type MedalId } from "@polly/sim";

export interface MarcadeHost {
  marcade?: (action: string, data: object) => Promise<unknown>;
}

export const medalDef = (id: MedalId) => MEDALS.find((m) => m.id === id)!;
export const medalName = (id: MedalId, lang: "en" | "de") => medalDef(id)[lang];

/** Reports medals and progress, each medal once per session (the host ignores repeats anyway). */
export class MarcadeReporter {
  private sent = new Set<MedalId>();
  private lastProgress = "";
  constructor(private host: MarcadeHost) {}

  medal(id: MedalId, lang: "en" | "de"): boolean {
    if (this.sent.has(id) || !this.host.marcade) return false;
    this.sent.add(id);
    const m = medalDef(id);
    void this.host.marcade("io.marcade.medal", { id, name: m[lang], icon: m.icon }).catch(() => undefined);
    return true;
  }

  /** Stars are always 0..3 (playbook C0); level = book size. Sent only when it changed. */
  progress(stars: number, level: number): boolean {
    if (!this.host.marcade) return false;
    const s = Math.max(0, Math.min(3, Math.floor(stars) || 0));
    const l = Math.max(0, Math.min(9999, Math.floor(level) || 0));
    const key = `${s}|${l}`;
    if (key === this.lastProgress) return false;
    this.lastProgress = key;
    void this.host.marcade("io.marcade.progress", { stars: s, level: l }).catch(() => undefined);
    return true;
  }
}
