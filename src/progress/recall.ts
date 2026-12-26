/**
 * The mistake history: which words each hide-mode session got right and which it missed, and how strongly a word missed
 * before is marked now. One row per stretch of words with the same result, cut at page ends so a page reads only its own
 * rows. It stays in the app's database; nothing sends it.
 */
import type { ErrorClass } from "@tilawa/core";
import { useSyncExternalStore } from "react";
import { quran } from "../quran/data";
import type { recall } from "../recite/state";
import { db } from "./db";

// --- The rule -----------------------------------------------------------------------------------------------

/** A word is judged on this many of its latest sessions. */
export const SESSIONS = 12;
/** A miss counts 1 in the word's latest session, and this much less for every session it has been recited in since. */
const FADE = 0.7;
/** A word is marked while its misses add up to the first of these, more strongly from each of the next two. */
const LEVELS = [0.35, 1, 1.4];

/** How strongly a word is marked: 0 not at all, 3 the most. */
export type Level = 0 | 1 | 2 | 3;

/**
 * The mark of a word from its sessions, latest first, each true if it was missed. Missed once: 2, then 1 the next two
 * times it is right, and the third clears it. Missed twice running: 3, and the fifth clears it. However often it was
 * missed, six in a row clear it.
 */
export function levelOf(missed: boolean[]): Level {
  const sum = missed.slice(0, SESSIONS).reduce((n, m, i) => (m ? n + FADE ** i : n), 0);
  return LEVELS.filter((l) => sum >= l).length as Level;
}

/** How many more sessions with the word right clear its mark. */
export function toClear(missed: boolean[]): number {
  let n = 0;
  while (levelOf([...Array<boolean>(n).fill(false), ...missed])) n++;
  return n;
}

// --- The history --------------------------------------------------------------------------------------------

/** One session's result for a word. A missed one has the kind of mistake, and `finding`: the first word it covers. */
export type Result = { at: number; error?: ErrorClass; finding?: number };

type Row = { from_g: number; to_g: number; at: number; error: ErrorClass | null; finding: number | null };

const listeners = new Set<() => void>();
/** The pages read since the last change: their missed words' results, and the marks those come to. */
const pages = new Map<number, { results: ReadonlyMap<number, Result[]>; levels: ReadonlyMap<number, Level> }>();
/** The same for every page without marks, so a change elsewhere doesn't re-render it. */
const NONE: ReadonlyMap<number, Level> = new Map();
const NO_RESULTS: Result[] = [];
let repeating: Repeat[] | undefined;
const changed = () => {
  pages.clear();
  repeating = undefined;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Saves the session that began at `at`, in place of what was saved for it before (a mistake disputed after Stop). */
export function saveRecall(at: number, { right, missed }: ReturnType<typeof recall>) {
  const rows: [from: number, to: number, error: ErrorClass | null, finding: number | null][] = [];
  const add = (from: number, to: number, error: ErrorClass | null, finding: number | null) => {
    for (let end; from <= to; from = end + 1) {
      end = Math.min(to, quran.pageRange(quran.pageOfG(from))[1]);
      rows.push([from, end, error, finding]);
    }
  };
  for (const m of missed) add(m.from, m.to, m.error, m.from);
  for (let i = 0, from = 0; i < right.length; i++) {
    if (right[i + 1] === right[i] + 1) continue;
    add(right[from], right[i], null, null);
    from = i + 1;
  }
  db.withTransactionSync(() => {
    db.runSync("DELETE FROM recall WHERE at = ?", at);
    // Two mistakes can start at the same word (a wrong word, then the passage skipped from it): the longer one covers both.
    for (const r of rows)
      db.runSync(
        "INSERT INTO recall (from_g, to_g, error, finding, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (from_g, at) DO UPDATE SET to_g = excluded.to_g, error = excluded.error, finding = excluded.finding WHERE excluded.to_g > to_g",
        ...r,
        at,
      );
  });
  changed();
}

/** Takes a mistake out of the history, off every word it covers: the reader says it wasn't one. */
export function forgetMiss(at: number, finding: number) {
  db.runSync("DELETE FROM recall WHERE at = ? AND finding = ?", at, finding);
  changed();
}

/** The words on `page` missed in one of their latest sessions, each with its results in them, latest first. */
export function pageHistory(page: number): Map<number, Result[]> {
  const [first, last] = quran.pageRange(page);
  const words = Array.from({ length: last - first + 1 }, (): Result[] => []);
  let open = words.length;
  for (const r of db.getEachSync<Row>("SELECT * FROM recall WHERE from_g BETWEEN ? AND ? ORDER BY at DESC", first, last)) {
    for (let g = r.from_g; g <= r.to_g; g++) {
      const of = words[g - first];
      if (of.length === SESSIONS || of[of.length - 1]?.at === r.at) continue;
      of.push({ at: r.at, error: r.error ?? undefined, finding: r.finding ?? undefined });
      if (of.length === SESSIONS) open--;
    }
    // Older sessions stay unread once every word has all that count.
    if (!open) break;
  }
  return new Map(words.map((of, i) => [first + i, of] as const).filter(([, of]) => of.some((r) => r.error)));
}

/** Words in a row that keep going wrong together: a word, or a passage skipped each time. */
export type Repeat = { from: number; to: number; missed: number; sessions: number; level: Level };

/** The mistakes that keep coming back: words still marked and missed in two sessions or more, the strongest first. */
export function repeats(): Repeat[] {
  const missed = db.getAllSync<Row>("SELECT DISTINCT from_g FROM recall WHERE error IS NOT NULL ORDER BY from_g");
  const out: Repeat[] = [];
  for (const page of new Set(missed.map((r) => quran.pageOfG(r.from_g))))
    for (const [g, results] of pageHistory(page)) {
      const misses = missesOf(results);
      const [times, level] = [misses.filter(Boolean).length, levelOf(misses)];
      if (times < 2 || !level) continue;
      const last = out[out.length - 1];
      if (last?.to === g - 1 && last.missed === times && last.sessions === results.length && last.level === level) last.to = g;
      else out.push({ from: g, to: g, missed: times, sessions: results.length, level });
    }
  return out.sort((a, b) => b.level - a.level || b.missed - a.missed || a.from - b.from);
}

export const missesOf = (results: Result[]) => results.map((r) => !!r.error);

function read(page: number) {
  let p = pages.get(page);
  if (!p) {
    const results = pageHistory(page);
    const levels = new Map([...results].map(([g, r]) => [g, levelOf(missesOf(r))] as const).filter(([, l]) => l));
    pages.set(page, (p = { results, levels: levels.size ? levels : NONE }));
  }
  return p;
}

/** The marked words of a page. */
export const pageLevels = (page: number) => read(page).levels;

/** Whether a page read so far has a marked word, so a tap may be on one. */
export const anyMarked = () => [...pages.values()].some((p) => p.levels.size > 0);

// Each hook reads through the store: a plain read beside a version number would be memoized (see `useBookmarked`).

/** `pageLevels`, re-rendering when the history changes. */
export const usePageLevels = (page: number) => useSyncExternalStore(subscribe, () => pageLevels(page));

/** A word's latest results, latest first; empty for one never missed, and for no word. */
export const useWordHistory = (g: number | null) => useSyncExternalStore(subscribe, () => (g === null ? undefined : read(quran.pageOfG(g)).results.get(g)) ?? NO_RESULTS);

/** `repeats`, re-rendering when the history changes. */
export const useRepeats = () => useSyncExternalStore(subscribe, () => (repeating ??= repeats()));
