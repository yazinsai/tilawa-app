/**
 * Where one word is in an āyah's recording. Quran Foundation gives an āyah's timings as `[from, to, startMs, endMs]`
 * entries: words `from` (counted from 0) up to but not including `to`, so an entry can cover several words. They are
 * machine-made, and some āyāt split words differently from the app (بَعْدَ مَا in 2:181), skip one or stop early. So an
 * āyah's timings count only when its entries cover exactly the app's words, in order; otherwise the whole āyah plays,
 * never a wrong word.
 */
export type Entry = [from: number, to: number, startMs: number, endMs: number];

/** Seconds of the recording, and whether they hold that word alone. */
export type Span = { from: number; to: number; alone: boolean };

/** An entry shorter than this is a slip of the aligner, or too short to make out: the words around it play too. */
const SHORT_MS = 120;

/** The entries of an API answer. Some recitations send their numbers as strings. */
export const entriesOf = (segments: unknown): Entry[] =>
  Array.isArray(segments) ? segments.map((s) => (Array.isArray(s) ? s.slice(0, 4).map(Number) : []) as Entry) : [];

/** Word `word` (counted from 1) of an āyah of `words` words, or null when the timings don't fit the āyah. */
export function spanOf(entries: readonly Entry[], words: number, word: number): Span | null {
  let next = 0;
  let time = 0;
  for (const [from, to, start, end] of entries) {
    if (from !== next || !(to > from) || !(start >= time) || !Number.isFinite(end)) return null;
    next = to;
    time = start;
  }
  if (next !== words) return null;
  const i = entries.findIndex(([from, to]) => word > from && word <= to);
  if (i < 0) return null;
  const short = entries[i][3] - entries[i][2] < SHORT_MS;
  const first = entries[short ? Math.max(0, i - 1) : i];
  const last = entries[short ? Math.min(entries.length - 1, i + 1) : i];
  if (last[3] <= first[2]) return null;
  return { from: first[2] / 1000, to: last[3] / 1000, alone: first === last && first[1] - first[0] === 1 };
}

/** Sound under this share of the loudest is the room, not the reciter. */
const QUIET = 0.05;

/**
 * Seconds at which the reciter falls silent, in a recording heard from `from` seconds to its end: the last 50 ms that
 * aren't quiet beside the loudest. An āyah's timings often stop before its last word does (by up to 2 s), and the
 * recording often runs on in silence after it.
 */
export function soundEnd(pcm: Float32Array, rate: number, from: number): number {
  const step = Math.round(rate / 20);
  const levels: number[] = [];
  const first = Math.max(0, Math.floor(from * rate));
  for (let i = first; i < pcm.length; i += step) {
    const end = Math.min(pcm.length, i + step);
    let sum = 0;
    for (let k = i; k < end; k++) sum += pcm[k] * pcm[k];
    levels.push(Math.sqrt(sum / (end - i)));
  }
  const loudest = levels.reduce((a, b) => Math.max(a, b), 0);
  const last = levels.findLastIndex((l) => l > loudest * QUIET);
  return Math.min(pcm.length, first + (last + 1) * step) / rate;
}
