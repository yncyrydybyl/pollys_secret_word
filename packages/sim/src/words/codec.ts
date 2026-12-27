/*
 * Compact word-list codec: sorted words, prefix-delta, one byte per letter, base64.
 * Each word becomes (5 - p) bytes where p is the length of the prefix shared with the previous
 * word; the first byte carries p in its top bits (p * 32 + letter code). An optional key xors the
 * bytes with a mulberry32 stream, so the answer list is not readable at a glance in the bundle.
 * (It is a co-op game: anyone who digs in devtools only spoils their own crew.)
 */
import { hash32, mulberry32 } from "../rng";

export const WORD_LEN = 5;
/** Letter codes 0..28. English uses A-Z, German adds Ä Ö Ü (one letter each). */
export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += b === undefined ? "=" : B64[(n >> 6) & 63]!;
    out += c === undefined ? "=" : B64[n & 63]!;
  }
  return out;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0, acc = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64.indexOf(clean[i]!);
    if (v < 0) throw new Error("bad base64");
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, o);
}

function xorStream(bytes: Uint8Array, key: string): void {
  const next = mulberry32(hash32("polly-key|" + key));
  for (let i = 0; i < bytes.length; i++) bytes[i]! ^= Math.floor(next() * 256);
}

export function isWord(w: string): boolean {
  if (w.length !== WORD_LEN) return false;
  for (const ch of w) if (ALPHABET.indexOf(ch) < 0) return false;
  return true;
}

/** Sorted by letter code (so Ä Ö Ü sort after Z), which is also the codec order. */
export function compareWords(a: string, b: string): number {
  for (let i = 0; i < WORD_LEN; i++) {
    const d = ALPHABET.indexOf(a[i]!) - ALPHABET.indexOf(b[i]!);
    if (d) return d;
  }
  return 0;
}

export function encodeWords(words: readonly string[], key?: string): string {
  const sorted = [...new Set(words)].sort(compareWords);
  const bytes: number[] = [];
  let prev = "";
  for (const w of sorted) {
    if (!isWord(w)) throw new Error(`not a word: ${w}`);
    let p = 0;
    while (p < WORD_LEN - 1 && prev[p] === w[p]) p++;
    for (let i = p; i < WORD_LEN; i++) {
      const code = ALPHABET.indexOf(w[i]!);
      bytes.push(i === p ? p * 32 + code : code);
    }
    prev = w;
  }
  const arr = Uint8Array.from(bytes);
  if (key) xorStream(arr, key);
  return toBase64(arr);
}

export function decodeWords(b64: string, key?: string): string[] {
  const bytes = fromBase64(b64);
  if (key) xorStream(bytes, key);
  const out: string[] = [];
  let prev = "";
  let i = 0;
  while (i < bytes.length) {
    const first = bytes[i++]!;
    const p = first >> 5;
    if (p > WORD_LEN - 1 || (p > 0 && !prev)) throw new Error("bad word data");
    let w = prev.slice(0, p) + ALPHABET[first & 31]!;
    for (let k = p + 1; k < WORD_LEN; k++) {
      const c = bytes[i++];
      if (c === undefined || c >= ALPHABET.length) throw new Error("bad word data");
      w += ALPHABET[c]!;
    }
    out.push(w);
    prev = w;
  }
  return out;
}
