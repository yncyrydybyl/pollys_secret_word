/*
 * UI language (EN/DE, German with "du"). This is the player's language for menus and Polly's
 * lines; the ROOM language (config event) picks the word list and the keyboard.
 * Precedence: ?lang= → saved choice (polly.lang) → client language → browser → en.
 */
import { en, type MessageKey } from "./en";
import { de } from "./de";

export type UiLang = "en" | "de";
export type { MessageKey };
const DICTS: Record<UiLang, Record<MessageKey, string>> = { en, de };

let lang: UiLang = "en";
const listeners = new Set<() => void>();

export const normLang = (l?: string | null): UiLang | null => {
  const s = (l ?? "").toLowerCase().slice(0, 2);
  return s === "de" ? "de" : s === "en" ? "en" : null;
};

const saved = () => { try { return localStorage.getItem("polly.lang"); } catch { return null; } };
const setDocLang = (l: UiLang) => { if (typeof document !== "undefined") document.documentElement.lang = l; };

export function initLang(q: URLSearchParams) {
  lang = normLang(q.get("lang")) ?? normLang(saved()) ?? normLang(q.get("clientLanguage")) ??
    (typeof navigator !== "undefined" ? normLang(navigator.languages?.[0] ?? navigator.language) : null) ?? "en";
  setDocLang(lang);
}

export function setLang(l: UiLang) {
  lang = l;
  try { localStorage.setItem("polly.lang", l); } catch { /* blocked */ }
  setDocLang(l);
  listeners.forEach((f) => f());
}

/** The chat app changed its language: follow it unless the player chose one. */
export function onClientLanguage(l?: string) {
  if (saved()) return;
  const n = normLang(l);
  if (n && n !== lang) { lang = n; setDocLang(n); listeners.forEach((f) => f()); }
}

export const onLang = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
export const getLang = () => lang;

export function t(k: MessageKey, vars: Record<string, string | number> = {}): string {
  const s = DICTS[lang][k] ?? en[k] ?? k;
  return s.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? ""));
}

/** For tests: every key of a dictionary and its {placeholders}. */
export const dicts = DICTS;

/** "3 h 12 min" until `ms` from now. */
export function duration(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return t("time.lt1");
  const h = Math.floor(m / 60);
  return h > 0 ? t("time.hm", { h, m: m % 60 }) : t("time.m", { m });
}
