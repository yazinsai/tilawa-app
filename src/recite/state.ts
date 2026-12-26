import type { CheckerEvent, ErrorClass, TrackerState } from "@tilawa/core";
import { groupOf, isPronunciation } from "./pronunciation";
import type { PronGroup } from "./pronunciation";

export type ReciteStatus = "idle" | "loading" | "listening" | "paused" | "stopping" | "error";

/**
 * Why a take paused: the mic was interrupted (a call, Siri, another app, or buffers that stopped arriving, which the
 * app can't always tell apart), or the app left the foreground.
 */
export type PauseReason = "interrupted" | "background";

/**
 * A checker finding at word `g`: a memorization mistake, or with Pronunciation Mode on, a pronunciation note (its
 * `errorClass` says which). `state` follows suspected → confirmed | resolved; an `uncertain` one is dropped. A suspected
 * omission the engine says is owed (`CheckerEvent.due`: the reader read on past it) is `due`, shown like a confirmed one
 * until it ends.
 * The SDK numbers checker events per session, so a take that rolls on into another session reuses ids: `id` is
 * `sessionId:checkerId`, unique across the take.
 */
export type Mistake = {
  id: string;
  sessionId: string;
  checkerId: string;
  g: number;
  state: "suspected" | "due" | "confirmed" | "resolved";
  errorClass: ErrorClass;
  expected?: string;
  observed?: string;
  madd?: CheckerEvent["madd"];
  timeMs: number;
  /** Hide mode was on when it was first found: it counts in the mistake history. */
  fromMemory?: boolean;
};

/** A skip: the reader jumped ahead past one or more words. */
export const isSkip = (c: ErrorClass) => c === "omitted_word" || c === "skipped_passage";

/**
 * Teacher mode: the reader is held at a shown memorization mistake (`id`, at word `g`) until they say the word right,
 * tap Skip, or fail TRIES times. `phase`: their attempt plays back while the mic is muted (`play`; a skip has no attempt
 * to play and starts at `listen`), then the app waits for a retry (`listen`), or it has given up (`gaveUp`) until the
 * reader is told. `at` is the tracker's latest lock,
 * steps back included (hide mode's `current` ignores them); `retry` is set while a pass that went back to `g` or before
 * reads on. `tries` counts the failed ones.
 */
export type Hold = { id: string; g: number; phase: "play" | "listen" | "gaveUp"; at?: number; retry: boolean; tries: number };

export type ReciteState = {
  status: ReciteStatus;
  error?: string;
  hide: boolean;
  /** This take checks pronunciation too (Pronunciation Mode was on when it started). */
  pronunciation: boolean;
  /** g of the tracker's locked position. */
  current?: number;
  /** The live session's latest tracker state (locked, ambiguous, lost, acquiring); kept after the stop, cleared by the next start. */
  tracker?: TrackerState;
  /** g's passed by the tracker this session. */
  said: Set<number>;
  /** Those of them said while hide mode was on: recited from memory. */
  recalled: Set<number>;
  hints: Set<number>;
  /** Keyed by `Mistake.id`. */
  mistakes: Map<string, Mistake>;
  disputed: Set<string>;
  /** When the take last started or resumed listening; unset while paused. */
  startedAt?: number;
  /** The take's earlier stretches of listening, [from, to], each closed by a pause: the recited time leaves pauses out. */
  recited: [number, number][];
  paused?: PauseReason;
  /** Hide mode: the tracker's walk since it jumped past the reach, [first g, latest g], until it is followed or dropped. */
  ahead?: [number, number];
  /** A marked word the reader was sent to from the summary, until that word scrolls itself into view. */
  reveal?: number;
  /** The marked word the summary's card is about, boxed while that card is up. */
  pointed?: number;
  /** The latest memorization mistake to show for the first time, until the reader has been told (a card, a haptic). */
  alert?: { id: string; g: number };
  /** This take holds the reader at each mistake (Teacher mode was on when it started). */
  teacher: boolean;
  hold?: Hold;
  /** Mistakes the reader skipped or gave up on while held, by `Mistake.id`: the summary lists them for review. */
  review: Set<string>;
};

export type ReciteAction =
  | { type: "start"; at: number; pronunciation?: boolean; teacher?: boolean }
  | { type: "listening" }
  | { type: "pause"; reason: PauseReason; at: number }
  | { type: "resume"; at: number }
  | { type: "stop" }
  | { type: "stopped" }
  | { type: "fail"; error: string }
  /** A locked position at `g`; `from` is where its evidence span starts, used on the first lock only. */
  | { type: "locked"; g: number; from?: number }
  /** The live session's tracker state, from each of its position events. */
  | { type: "tracker"; state: TrackerState }
  | { type: "checker"; sessionId: string; event: CheckerEvent; g: number }
  /** Reveal the first word at or after `from` that is still hidden, up to `last` (the Quran's last word). */
  | { type: "hint"; from: number; last: number }
  | { type: "dispute"; id: string }
  | { type: "hide"; on: boolean }
  /** Send the view to word `g`; without `g`, the word got there. */
  | { type: "reveal"; g?: number }
  /** The summary's card is about word `g`; without `g`, it has closed. */
  | { type: "point"; g?: number }
  /** The reader has been told about the latest mistake. */
  | { type: "alert" }
  /** The held attempt has played back: the app listens for the retry. */
  | { type: "heard"; id: string }
  /** The reader moves on from the hold (Skip, or the give-up note closes): its mistake is kept for review. */
  | { type: "skip" }
  /** A session checked the wrong passage: its findings go. */
  | { type: "drop"; sessionId: string };

export const initialState: ReciteState = {
  status: "idle",
  hide: false,
  pronunciation: false,
  said: new Set(),
  recalled: new Set(),
  hints: new Set(),
  mistakes: new Map(),
  disputed: new Set(),
  recited: [],
  teacher: false,
  review: new Set(),
};

/** Every stretch the take listened, the open one ending at `now`. */
export const recitedSpans = (s: ReciteState, now: number): [number, number][] =>
  s.startedAt === undefined ? s.recited : [...s.recited, [s.startedAt, now]];

/**
 * A forward step this short is a walk: the tracker reports every word or two, so the words between are said. A longer
 * jump (a skipped āyah, a relocation) or a step back marks only where it lands, so skipped words stay hidden.
 */
const WALK = 3;
/** How far back the first lock's evidence span may reach. */
const SPAN = 12;
/**
 * Hide mode is reciting from memory, in order: once locked, the take only moves forward, at most this many words at a
 * time (past WALK, the words between stay hidden: a skipped short āyah). A jump anywhere else (a repeated opening that sends the tracker to another āyah, a step back to repeat) is
 * ignored, and so is a mistake past that reach, until the tracker comes back to the reciter's place. A jump forward
 * that the tracker then walks on from for this many words is the reciter skipping ahead (a longer āyah): the take
 * follows it, and the skipped words stay hidden.
 */
const AHEAD = 6;
const offPath = (s: ReciteState, g: number) => s.hide && s.current !== undefined && (g <= s.current || g - s.current > AHEAD);

/** Whether a finding shows: confirmed, or an omission still owed. */
const shown = (m: Mistake) => m.state === "confirmed" || m.state === "due";

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * A retry counts once it reads this many words past the held word with its span unbroken: the tracker drops a word
 * that didn't fit from its span within a word or two (a wrong word restarts the span after it).
 */
const PAST = 2;
/** Failed tries before the hold gives up. */
const TRIES = 3;

const failed = (h: Hold): Hold => ({ ...h, retry: false, tries: h.tries + 1, phase: h.tries + 1 >= TRIES ? "gaveUp" : h.phase });

/**
 * The hold after a lock at `g` whose span starts at `from`; undefined once the held word was said right. The checker
 * stays silent on a retry, right or wrong, so the evidence is the tracker's: a step back to the word or before, then a
 * walk past it whose span still starts at or before it.
 */
function retried(h: Hold, g: number, from?: number): Hold | undefined {
  if (h.phase === "gaveUp") return h;
  if (h.at !== undefined && g < h.at) return { ...h, at: g, retry: g <= h.g };
  if (!h.retry) return { ...h, at: g };
  if (from === undefined) return { ...h, at: g };
  if (from > h.g) return failed({ ...h, at: g });
  return g >= h.g + PAST ? undefined : { ...h, at: g };
}

/** Marks words said, and with hide mode on, recited from memory. */
const say = (s: ReciteState, words: number[]) => ({
  said: new Set([...s.said, ...words]),
  ...(s.hide && { recalled: new Set([...s.recalled, ...words]) }),
});

/** The state after a locked position, as follow-along and hide mode see it. */
function moved(s: ReciteState, a: { g: number; from?: number }): ReciteState {
  if (a.g === s.current) return s;
  if (offPath(s, a.g)) {
    if (a.g < s.current!) return s; // a step back
    const run = s.ahead;
    if (run?.[1] === a.g) return s;
    if (!run || a.g < run[1] || a.g - run[1] > WALK) return { ...s, ahead: [a.g, a.g] };
    if (a.g - run[0] < AHEAD) return { ...s, ahead: [run[0], a.g] };
    return { ...s, current: a.g, ahead: undefined, ...say(s, range(run[0], a.g)) };
  }
  const prev = s.current;
  const walked =
    prev !== undefined && a.g > prev && a.g - prev <= WALK
      ? range(prev + 1, a.g)
      : prev === undefined && a.from !== undefined && a.from <= a.g && a.g - a.from <= SPAN
        ? range(a.from, a.g)
        : [a.g];
  return { ...s, current: a.g, ahead: undefined, ...say(s, walked) };
}

/** Ends the hold without a correct retry: its mistake joins the review list. */
const letGo = (s: ReciteState): ReciteState => (s.hold ? { ...s, hold: undefined, review: new Set([...s.review, s.hold.id]) } : s);

export function reduce(s: ReciteState, a: ReciteAction): ReciteState {
  switch (a.type) {
    case "start":
      // A new take keeps hide mode and clears what the last one marked.
      return { ...initialState, hide: s.hide, pronunciation: !!a.pronunciation, teacher: !!a.teacher, status: "loading", startedAt: a.at };
    case "listening":
      return s.status === "loading" ? { ...s, status: "listening", tracker: s.tracker ?? "acquiring" } : s;
    case "pause":
      // A second pause (a resume that failed) only takes the new reason. A take still starting can pause too.
      if (s.status === "paused") return s.paused === a.reason ? s : { ...s, paused: a.reason };
      if (s.status !== "listening" && s.status !== "loading") return s;
      return { ...s, status: "paused", paused: a.reason, recited: recitedSpans(s, a.at), startedAt: undefined };
    case "resume":
      return s.status === "paused" ? { ...s, status: "listening", tracker: s.tracker ?? "acquiring", paused: undefined, startedAt: a.at } : s;
    case "stop":
      return s.status === "loading" || s.status === "listening" || s.status === "paused" ? { ...s, status: "stopping" } : s;
    case "stopped":
      // A hold still on at the stop was never said right.
      return { ...letGo(s), status: "idle", current: undefined, paused: undefined };
    case "fail":
      return { ...s, status: "error", error: a.error, current: undefined };
    case "locked": {
      if (!s.hold) return moved(s, a);
      const hold = retried(s.hold, a.g, a.from);
      return { ...moved(s, a), hold };
    }
    case "checker": {
      const { event: e, g, sessionId } = a;
      const id = `${sessionId}:${e.id}`;
      if (s.hide && s.current !== undefined && g - s.current > AHEAD && !s.mistakes.has(id)) return s;
      const mistakes = new Map(s.mistakes);
      const was = s.mistakes.get(id);
      // Once owed, a suspected omission stays owed until it ends.
      const state = e.state === "suspected" && (e.due || was?.state === "due") ? "due" : e.state;
      const m: Mistake | undefined =
        state === "uncertain"
          ? undefined
          : { id, sessionId, checkerId: e.id, g, state, errorClass: e.errorClass, expected: e.expected, observed: e.observed, madd: e.madd, timeMs: e.timeMs, fromMemory: was ? was.fromMemory : s.hide };
      if (m) mistakes.set(id, m);
      else mistakes.delete(id);
      // The reader hears of each new mistake or v5 pronunciation finding once, when it first shows (an owed word later
      // confirmed isn't news), and not at all if it is taken down first. Teacher mode holds only on memorization mistakes,
      // and keeps pronunciation notes quiet: their underline and the summary still show them.
      const showing = !!m && shown(m);
      const isPron = isPronunciation(e.errorClass);
      const news = showing && !(was && shown(was));
      const memNews = news && !isPron;
      let alert = s.alert;
      if (news && !(isPron && s.teacher)) alert = { id, g };
      else if (!showing && alert?.id === id) alert = undefined;
      let hold = s.hold;
      // Teacher mode holds the reader at a memorization mistake as it first shows. The held one taken down (resolved:
      // an owed word said after all) lets go; a new finding at the held word during a retry fails that try.
      if (memNews && s.teacher && !hold && s.status === "listening") hold = { id, g, phase: isSkip(e.errorClass) ? "listen" : "play", at: s.current, retry: false, tries: 0 };
      else if (hold?.id === id && !showing) hold = undefined;
      else if (hold?.retry && g === hold.g && id !== hold.id && !isPronunciation(e.errorClass) && (e.state === "suspected" || e.state === "confirmed")) hold = failed(hold);
      // A verdict first seen during the final flush has no live retry. Keep it reachable from the summary.
      const review = memNews && s.teacher && s.status === "stopping" ? new Set([...s.review, id]) : s.review;
      return { ...s, mistakes, alert, hold, review };
    }
    case "tracker":
      return a.state === s.tracker ? s : { ...s, tracker: a.state };
    case "hint": {
      let g = a.from;
      // A word already uncovered by its mistake is in view: the hint goes to the next hidden one.
      while (g <= a.last && (s.said.has(g) || s.hints.has(g) || g === s.current || wordFlags(s, g) & W.uncovered)) g++;
      return g > a.last ? s : { ...s, hints: new Set([...s.hints, g]) };
    }
    case "dispute":
      // A disputed mistake no longer shows, so its card goes too.
      return s.disputed.has(a.id)
        ? s
        : { ...s, disputed: new Set([...s.disputed, a.id]), alert: s.alert?.id === a.id ? undefined : s.alert, hold: s.hold?.id === a.id ? undefined : s.hold };
    case "hide":
      return a.on === s.hide ? s : { ...s, hide: a.on };
    case "reveal":
      return a.g === s.reveal ? s : { ...s, reveal: a.g };
    case "point":
      return a.g === s.pointed ? s : { ...s, pointed: a.g };
    case "alert":
      return s.alert ? { ...s, alert: undefined } : s;
    case "heard":
      return s.hold?.id === a.id && s.hold.phase === "play" ? { ...s, hold: { ...s.hold, phase: "listen" } } : s;
    case "skip":
      return letGo(s);
    case "drop": {
      const mistakes = new Map([...s.mistakes].filter(([, m]) => m.sessionId !== a.sessionId));
      const gone = (id?: string) => id !== undefined && !mistakes.has(id);
      return { ...s, mistakes, alert: gone(s.alert?.id) ? undefined : s.alert, hold: gone(s.hold?.id) ? undefined : s.hold };
    }
  }
}

/**
 * What one word shows, as bit flags, so a word re-renders only when its own flags change. `uncovered` is a word hide
 * mode would hide, shown because it carries a memorization mistake: the reader sees what they missed.
 */
export const W = { current: 1, said: 2, hint: 4, mistake: 8, hidden: 16, note: 32, reveal: 64, uncovered: 128, pointed: 256 } as const;

/** The shown, undisputed finding at `g`, if any: a memorization mistake before a pronunciation note. */
export function mistakeAt(s: ReciteState, g: number): Mistake | undefined {
  let note: Mistake | undefined;
  for (const m of s.mistakes.values()) {
    if (m.g !== g || !shown(m) || s.disputed.has(m.id)) continue;
    if (!isPronunciation(m.errorClass)) return m;
    note ??= m;
  }
  return note;
}

export function wordFlags(s: ReciteState, g: number, marker = false): number {
  let f = 0;
  if (s.current === g && !marker) f |= W.current;
  if (s.said.has(g)) f |= W.said;
  if (marker) return f;
  if (s.hints.has(g)) f |= W.hint;
  const m = mistakeAt(s, g);
  if (m) f |= isPronunciation(m.errorClass) ? W.note : W.mistake;
  if (s.hide && !(f & (W.current | W.said | W.hint))) f |= f & W.mistake ? W.uncovered : W.hidden;
  if (s.reveal === g) f |= W.reveal;
  if (s.pointed === g) f |= W.pointed;
  return f;
}

const shownOf = (s: ReciteState) => [...s.mistakes.values()].filter((m) => shown(m) && !s.disputed.has(m.id));
/** Shown memorization mistakes only: pronunciation notes never count as one. */
const mistakesOf = (s: ReciteState) => shownOf(s).filter((m) => !isPronunciation(m.errorClass));
/** The memorization mistakes the reader moved on from while held, still shown. */
const reviewOf = (s: ReciteState) => mistakesOf(s).filter((m) => s.review.has(m.id));

/**
 * What the summary can lead the reader to: the take's memorization mistakes, those of them skipped while held (Teacher
 * mode), or one group of its pronunciation notes.
 */
export type MarkKind = "mistake" | "review" | PronGroup;

/**
 * Among the words carrying a kind of mark (shown, undisputed; each word once, in reading order), the first one after
 * word `after`, or round again to the first, with its place among them (1-based). Undefined when there are none.
 */
export function nextMark(s: ReciteState, kind: MarkKind, after = -1): { g: number; at: number; of: number } | undefined {
  const marked = kind === "mistake" ? mistakesOf(s) : kind === "review" ? reviewOf(s) : shownOf(s).filter((m) => groupOf(m.errorClass) === kind);
  const all = [...new Set(marked.map((m) => m.g))].sort((x, y) => x - y);
  const g = all.find((w) => w > after) ?? all[0];
  return g === undefined ? undefined : { g, at: all.indexOf(g) + 1, of: all.length };
}

/**
 * The stop-sheet numbers. `mistakes` are memorization mistakes; pronunciation notes are counted apart, in total and by
 * group, and only for a take that checked pronunciation.
 */
export function summary(s: ReciteState, pageOfG: (g: number) => number) {
  const notes: Partial<Record<PronGroup, number>> = {};
  for (const m of shownOf(s)) {
    const group = groupOf(m.errorClass);
    if (group) notes[group] = (notes[group] ?? 0) + 1;
  }
  return {
    words: s.said.size,
    mistakes: mistakesOf(s).length,
    hints: s.hints.size,
    /** Words to go over again: each missed retry or late memorization verdict. */
    review: new Set(reviewOf(s).map((m) => m.g)).size,
    pages: [...new Set([...s.said].map(pageOfG))].sort((x, y) => x - y),
    pronunciation: s.pronunciation ? { total: Object.values(notes).reduce((a, n) => a + n, 0), byGroup: notes } : undefined,
  };
}

/**
 * A hide-mode take's result per page, in page order: the words recited on it, and the shown, undisputed
 * memorization mistakes located on it (pronunciation notes don't colour the heatmap). A mistake counts where it is,
 * even on words that were never said (a skipped āyah).
 */
export function pageResults(s: ReciteState, pageOfG: (g: number) => number) {
  const byPage = new Map<number, { page: number; words: number; mistakes: number }>();
  const at = (g: number) => {
    const p = pageOfG(g);
    if (!byPage.has(p)) byPage.set(p, { page: p, words: 0, mistakes: 0 });
    return byPage.get(p)!;
  };
  for (const g of s.said) at(g).words++;
  for (const m of mistakesOf(s)) at(m.g).mistakes++;
  return [...byPage.values()].sort((a, b) => a.page - b.page);
}

/** Words from `from` to `to` missed the same way: one finding, which for a skip covers every word skipped. */
export type Missed = { from: number; to: number; error: ErrorClass };

/**
 * What a take says about the reader's memory of each word, for the mistake history: only what was recited, or found,
 * while hide mode was on. A missed word stays missed even if it was then said right (a correction, a Teacher mode
 * retry), and a word shown as a hint is neither: the reader read it. `endOf` gives the last word of a skip from its
 * first word and the phonemes expected.
 */
export function recall(s: ReciteState, endOf: (g: number, expected?: string) => number): { right: number[]; missed: Missed[] } {
  const missed = mistakesOf(s)
    .filter((m) => m.fromMemory)
    .map((m) => ({ from: m.g, to: isSkip(m.errorClass) ? endOf(m.g, m.expected) : m.g, error: m.errorClass }));
  const wrong = new Set(missed.flatMap((m) => range(m.from, m.to)));
  return { right: [...s.recalled].filter((g) => !wrong.has(g) && !s.hints.has(g)).sort((a, b) => a - b), missed };
}
