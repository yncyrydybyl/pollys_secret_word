/*
 * Small pictures for the DOM, drawn in code as SVG strings (100-unit design space, one ink weight,
 * like Sorting Socks). Feedback never relies on colour alone: each mark has its own shape
 * (feather, curled feather, pebble) and a text label next to it for screen readers.
 */
import { hash32, type Mark } from "@polly/sim";

export const INK = "#1d1a24";
export const PAPER = "#fff8e7";
export const MARK_COLOR: Record<Mark, string> = { crisp: "#f2b33d", wobbly: "#2bb3a3", swallowed: "#8a8f98" };
const W = 6; // outline in a 100 box drawn at ~20 px: about 1.2 px

const svg = (body: string, cls = "", view = "0 0 100 100") => `<svg class="${cls}" viewBox="${view}" aria-hidden="true" focusable="false">${body}</svg>`;

/** Gold feather (crisp): straight, proud. */
const FEATHER = "M50 6C70 22 76 50 66 74C61 86 55 92 50 96C45 92 39 86 34 74C24 50 30 22 50 6Z";
/** Teal feather with a curl at the tip (wobbly). */
const CURL = "M44 92C34 74 30 52 38 34C44 20 58 12 70 16C82 20 82 36 70 38C62 40 60 32 66 30C56 30 50 44 52 58C54 72 58 82 56 94Z";
/** Grey pebble (swallowed). */
const PEBBLE = "M18 60C14 44 28 30 48 30C70 30 88 42 86 60C84 76 66 84 48 82C30 80 20 74 18 60Z";

export function markSvg(m: Mark, cls = "mark"): string {
  const c = MARK_COLOR[m];
  if (m === "crisp")
    return svg(`<path d="${FEATHER}" fill="${c}" stroke="${INK}" stroke-width="${W}" stroke-linejoin="round"/><path d="M50 18V94M50 40L62 30M50 56L64 46M50 40L38 30M50 56L36 46" fill="none" stroke="${INK}" stroke-width="${W * 0.7}" stroke-linecap="round"/>`, cls);
  if (m === "wobbly")
    return svg(`<path d="${CURL}" fill="${c}" stroke="${INK}" stroke-width="${W}" stroke-linejoin="round"/><path d="M48 90C42 72 40 56 46 42" fill="none" stroke="${INK}" stroke-width="${W * 0.7}" stroke-linecap="round"/>`, cls);
  return svg(`<path d="${PEBBLE}" fill="${c}" stroke="${INK}" stroke-width="${W}" stroke-linejoin="round"/><path d="M34 50Q42 44 52 46" fill="none" stroke="${PAPER}" stroke-width="${W * 0.8}" stroke-linecap="round" opacity=".7"/>`, cls);
}

/** A round ship's cracker with docking holes; eaten ones carry a bite and the eater's colour ring. */
export function crackerSvg(state: "free" | "eaten" | "chewing", color = "#e9b872"): string {
  const holes = [[38, 38], [62, 38], [50, 52], [38, 66], [62, 66]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="${INK}" opacity=".55"/>`).join("");
  if (state === "free")
    return svg(`<circle cx="50" cy="52" r="38" fill="#f4c983" stroke="${INK}" stroke-width="${W}"/><circle cx="50" cy="52" r="28" fill="none" stroke="#c98d3e" stroke-width="3" stroke-dasharray="6 7"/>${holes}`, "cracker");
  const bite = `<path d="M74 14a14 14 0 1 0 14 22a12 12 0 1 0 2 20" fill="none"/>`;
  const body = `<path d="M50 14A38 38 0 1 0 88 52C80 52 76 46 78 40C70 40 66 32 70 26C62 26 58 20 60 14Q55 13 50 14Z" fill="#f4c983" stroke="${INK}" stroke-width="${W}" stroke-linejoin="round"/>`;
  return svg(`<circle cx="50" cy="52" r="46" fill="${state === "chewing" ? PAPER : color}" stroke="${INK}" stroke-width="${W * 0.7}" opacity="${state === "chewing" ? 0.6 : 1}"/>${body}${holes}${bite}`, `cracker ${state}`);
}

/** Polly's head (favicon, splash, buttons). */
export const POLLY_HEAD = `<path d="M22 70C14 44 28 16 54 14C76 12 92 28 90 50C88 70 72 84 52 84C38 84 26 80 22 70Z" fill="#ef6b5b" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
<path d="M40 16C34 4 44 0 48 10M52 14C52 2 64 2 60 14M30 24C20 14 28 6 36 16" fill="#ffc93c" stroke="${INK}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="60" cy="40" r="11" fill="#fff" stroke="${INK}" stroke-width="4"/><circle cx="63" cy="41" r="5" fill="${INK}"/><circle cx="65" cy="38" r="1.8" fill="#fff"/>
<path d="M76 46C92 44 100 56 94 68C90 76 82 76 80 70C86 66 86 58 78 58Z" fill="#ffd56b" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
<circle cx="48" cy="58" r="6" fill="#ff9fb0" opacity=".7"/>`;

export const pollyHeadSvg = (cls = "polly-head") => svg(POLLY_HEAD, cls);

/** Tiny icons for the top bar (drawn, not emoji fonts, so they look the same everywhere). */
export const ICON: Record<string, string> = {
  book: svg(`<path d="M14 22Q32 14 50 24Q68 14 86 22V82Q68 74 50 84Q32 74 14 82Z" fill="#a8643c" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M50 24V84" stroke="${INK}" stroke-width="6"/><path d="M24 34Q34 30 42 34M58 34Q68 30 76 34" stroke="${PAPER}" stroke-width="5" fill="none" stroke-linecap="round"/>`),
  card: svg(`<rect x="14" y="22" width="72" height="56" rx="10" fill="${PAPER}" stroke="${INK}" stroke-width="7"/><circle cx="32" cy="42" r="6" fill="#f2b33d"/><circle cx="50" cy="42" r="6" fill="#2bb3a3"/><circle cx="68" cy="42" r="6" fill="#8a8f98"/><path d="M28 62H72" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`),
  log: svg(`<path d="M50 10L60 38L90 40L66 58L74 88L50 70L26 88L34 58L10 40L40 38Z" fill="#ffc93c" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`),
  gear: svg(`<path d="M44 8H56L59 20L69 25L80 18L88 27L81 38L85 48L97 51V63L85 66L81 76L88 86L80 94L69 87L59 92L56 100H44L41 92L31 87L20 94L12 86L19 76L15 66L3 63V51L15 48L19 38L12 27L20 18L31 25L41 20Z" transform="translate(0 -4) scale(1 .96)" fill="#9fc7d6" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><circle cx="50" cy="54" r="14" fill="${PAPER}" stroke="${INK}" stroke-width="6"/>`),
  soundOn: svg(`<path d="M14 38H32L54 18V82L32 62H14Z" fill="${PAPER}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M66 34Q76 50 66 66M76 24Q94 50 76 76" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
  soundOff: svg(`<path d="M14 38H32L54 18V82L32 62H14Z" fill="${PAPER}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M66 36L90 64M90 36L66 64" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
  full: svg(`<path d="M14 38V14H38M62 14H86V38M86 62V86H62M38 86H14V62" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`),
  help: svg(`<circle cx="50" cy="50" r="40" fill="${PAPER}" stroke="${INK}" stroke-width="7"/><path d="M36 38Q38 24 52 24Q66 26 64 38Q62 48 52 52V60" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><circle cx="52" cy="74" r="5" fill="${INK}"/>`),
  pennant: svg(`<path d="M16 10V92" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M20 14L86 32L20 52Z" fill="#ef6b5b" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`),
  gift: svg(`<rect x="16" y="40" width="68" height="46" rx="6" fill="#ef6b5b" stroke="${INK}" stroke-width="7"/><rect x="10" y="28" width="80" height="16" rx="5" fill="#ffc93c" stroke="${INK}" stroke-width="7"/><path d="M50 28V86" stroke="${INK}" stroke-width="7"/><path d="M50 28Q36 8 28 20Q30 30 50 28Q64 8 72 20Q70 30 50 28" fill="${PAPER}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`),
  perch: svg(`<path d="M10 70H90" stroke="#a8643c" stroke-width="12" stroke-linecap="round"/><path d="M10 70H90" stroke="${INK}" stroke-width="3" stroke-linecap="round" opacity=".4"/>`),
  bowl: svg(`<path d="M10 44H90Q88 82 50 84Q12 82 10 44Z" fill="#8fc1ff" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><circle cx="36" cy="38" r="9" fill="#f4c983" stroke="${INK}" stroke-width="5"/><circle cx="58" cy="36" r="9" fill="#f4c983" stroke="${INK}" stroke-width="5"/><path d="M24 58Q50 66 76 58" fill="none" stroke="${PAPER}" stroke-width="5" stroke-linecap="round"/>`),
  del: svg(`<path d="M34 22H86V78H34L12 50Z" fill="${PAPER}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M50 38L70 62M70 38L50 62" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
};

/** A stable, friendly colour per crew member (never the three feedback colours). */
const CREW = ["#ff9e7a", "#8fc1ff", "#c9a7f2", "#ffa8c8", "#b5e08a", "#ffd27a", "#8fe3d0", "#f2a65a", "#a9b8ff", "#e6b3ff", "#ffb3a7", "#9ad0ec"];
export const crewColor = (mxid: string) => CREW[hash32(mxid) % CREW.length]!;
export const initialOf = (name: string) => ([...name.replace(/^@/, "").trim()][0] ?? "?").toLocaleUpperCase();

/** Sticker decoration for a book page from its seed: frame colour, doodle and tilt. */
export function stickerDeco(seed: number) {
  const frames = ["#ffd27a", "#8fe3d0", "#ffa8c8", "#a9b8ff", "#b5e08a", "#ff9e7a"];
  const doodles = ["star", "cloud", "anchor", "shell", "swirl", "wave", "sun", "boat"] as const;
  return {
    frame: frames[seed % frames.length]!,
    doodle: doodles[(seed >>> 4) % doodles.length]!,
    tilt: ((seed >>> 8) % 7) - 3,
    dots: (seed >>> 12) % 3,
  };
}

export function doodleSvg(kind: ReturnType<typeof stickerDeco>["doodle"]): string {
  const s = `stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`;
  switch (kind) {
    case "star": return svg(`<path d="M50 10L61 38L90 40L67 58L75 88L50 71L25 88L33 58L10 40L39 38Z" fill="#ffc93c" ${s}/>`);
    case "cloud": return svg(`<path d="M24 70Q8 70 12 54Q16 42 30 46Q32 28 50 28Q66 28 70 44Q88 40 90 56Q90 70 74 70Z" fill="#fff" ${s}/>`);
    case "anchor": return svg(`<circle cx="50" cy="20" r="9" fill="none" ${s}/><path d="M50 29V86M32 44H68M18 62Q22 86 50 86Q78 86 82 62" fill="none" ${s}/>`);
    case "shell": return svg(`<path d="M50 84L16 46Q20 16 50 14Q80 16 84 46Z" fill="#ffb3a7" ${s}/><path d="M50 84L34 22M50 84V16M50 84L66 22" fill="none" ${s}/>`);
    case "swirl": return svg(`<path d="M50 50Q58 42 50 36Q38 32 34 46Q32 62 50 66Q70 66 72 46Q72 22 48 20Q22 22 18 48Q18 80 52 84" fill="none" ${s}/>`);
    case "wave": return svg(`<path d="M8 60Q20 44 32 60T56 60T80 60T96 56" fill="none" ${s}/><path d="M8 78Q20 62 32 78T56 78T80 78" fill="none" ${s} opacity=".5"/>`);
    case "sun": return svg(`<circle cx="50" cy="50" r="18" fill="#ffc93c" ${s}/><path d="M50 12V22M50 78V88M12 50H22M78 50H88M23 23L30 30M70 70L77 77M77 23L70 30M30 70L23 77" ${s}/>`);
    case "boat": return svg(`<path d="M14 62H86L74 82H26Z" fill="#a8643c" ${s}/><path d="M50 14V62M50 18L78 54H50M50 26L26 54H50" fill="#fff8e7" ${s}/>`);
  }
}

/** data: URL of an SVG string (favicon, CSS backgrounds). */
export const dataUrl = (s: string) => `data:image/svg+xml,${encodeURIComponent(s.replace('<svg class=""', '<svg xmlns="http://www.w3.org/2000/svg"').replace(/<svg class="[^"]*"/, '<svg xmlns="http://www.w3.org/2000/svg"'))}`;

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
