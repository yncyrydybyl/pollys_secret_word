/*
 * Physical keyboard routing, kept free of DOM globals so it can be tested in node.
 */

/** The slice of an element `enterFeeds` looks at (an HTMLElement fits). */
export interface KeyTarget {
  closest?(selector: string): { matches(selector: string): boolean } | null;
}

/** Selector of the letter / feed / delete buttons of the in-game keyboard. */
export const SCREEN_KEY = ".kbd button[data-k]";

/**
 * Should a physical Enter feed Polly? Yes, unless focus sits on some other button (a dialog
 * button, the book, settings...): then Enter keeps its native meaning and runs that button.
 * A focused screen key counts as "no button", so a mouse click on Z followed by Enter feeds
 * and never types Z again.
 */
export function enterFeeds(target: KeyTarget | null | undefined): boolean {
  const btn = target?.closest?.("button");
  return !btn || btn.matches(SCREEN_KEY);
}
