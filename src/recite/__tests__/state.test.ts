import type { CheckerEvent } from "@tilawa/core";
import { initialState, nextMark, pageResults, recall, recitedSpans, reduce, summary, W, wordFlags } from "../state";
import type { ReciteAction, ReciteState } from "../state";

const run = (actions: ReciteAction[], from: ReciteState = initialState) => actions.reduce(reduce, from);
const checker = (id: string, state: CheckerEvent["state"], extra: Partial<CheckerEvent> = {}): CheckerEvent => ({
  type: "checker",
  v: 1,
  id,
  timeMs: 1000,
  state,
  errorClass: "wrong_word",
  location: { surah: 1, ayah: 2, word: 1 },
  confidence: 0.9,
  ...extra,
});

test("a take goes loading → listening → stopping → idle", () => {
  const s = run([{ type: "start", at: 5 }, { type: "listening" }, { type: "stop" }]);
  expect(s.status).toBe("stopping");
  expect(s.startedAt).toBe(5);
  expect(run([{ type: "stopped" }], s).status).toBe("idle");
});

test("listening only follows loading, so a late mic start can't revive a stopped take", () => {
  const s = run([{ type: "start", at: 0 }, { type: "stop" }, { type: "listening" }]);
  expect(s.status).toBe("stopping");
});

test("the first lock marks its evidence span said; a short walk marks every word on the way", () => {
  const s = run([{ type: "start", at: 0 }, { type: "locked", g: 3, from: 0 }, { type: "locked", g: 6 }]);
  expect(s.current).toBe(6);
  expect([...s.said].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6]);
});

test("a skipped āyah (a jump past the walk) leaves its words unsaid", () => {
  const s = run([{ type: "start", at: 0 }, { type: "locked", g: 10 }, { type: "locked", g: 11 }, { type: "locked", g: 19 }]);
  expect([...s.said]).toEqual([10, 11, 19]);
});

test("a long jump or a step back relocates without marking the gap", () => {
  const s = run([{ type: "start", at: 0 }, { type: "locked", g: 10 }, { type: "locked", g: 200 }, { type: "locked", g: 150 }]);
  expect([...s.said]).toEqual([10, 200, 150]);
  expect(s.current).toBe(150);
});

test("a repeated position is a no-op, so subscribers aren't woken", () => {
  const s = run([{ type: "start", at: 0 }, { type: "locked", g: 4 }]);
  expect(reduce(s, { type: "locked", g: 4 })).toBe(s);
});

test("mistakes follow suspected → confirmed, and an uncertain one disappears", () => {
  let s = run([{ type: "start", at: 0 }, { type: "checker", sessionId: "s1", event: checker("a", "suspected"), g: 7 }]);
  expect(wordFlags(s, 7) & W.mistake).toBe(0);
  s = reduce(s, { type: "checker", sessionId: "s1", event: checker("a", "confirmed", { expected: "x", observed: "y" }), g: 7 });
  expect(wordFlags(s, 7) & W.mistake).toBe(W.mistake);
  expect(s.mistakes.get("s1:a")).toMatchObject({ state: "confirmed", expected: "x", observed: "y" });
  s = reduce(s, { type: "checker", sessionId: "s1", event: checker("a", "uncertain"), g: 7 });
  expect(s.mistakes.size).toBe(0);
});

test("a disputed mistake stops showing and leaves the summary", () => {
  let s = run([{ type: "start", at: 0 }, { type: "locked", g: 7 }, { type: "checker", sessionId: "s1", event: checker("a", "confirmed"), g: 7 }]);
  expect(summary(s, () => 1).mistakes).toBe(1);
  s = reduce(s, { type: "dispute", id: "s1:a" });
  expect(wordFlags(s, 7) & W.mistake).toBe(0);
  expect(summary(s, () => 1).mistakes).toBe(0);
});

test("hide mode hides words until they are said or hinted; markers never hide", () => {
  let s = run([{ type: "hide", on: true }, { type: "start", at: 0 }, { type: "locked", g: 2, from: 0 }]);
  expect(s.hide).toBe(true);
  expect(wordFlags(s, 1) & W.hidden).toBe(0);
  expect(wordFlags(s, 3) & W.hidden).toBe(W.hidden);
  expect(wordFlags(s, 3, true)).toBe(0);
  s = reduce(s, { type: "hint", from: 0, last: 100 });
  expect([...s.hints]).toEqual([3]);
  expect(wordFlags(s, 3)).toBe(W.hint);
});

test("the summary counts words, hints and pages covered", () => {
  const s = run([
    { type: "hide", on: true },
    { type: "start", at: 0 },
    { type: "locked", g: 2, from: 0 },
    { type: "hint", from: 3, last: 100 },
    { type: "locked", g: 4 },
    { type: "locked", g: 6 },
  ]);
  expect(summary(s, (g) => (g < 5 ? 1 : 2))).toEqual({ words: 7, mistakes: 0, hints: 1, review: 0, pages: [1, 2] });
});

test("a pause holds the take until resumed, and its length is left out of the recited time", () => {
  const listening = run([{ type: "start", at: 1000 }, { type: "listening" }, { type: "locked", g: 4 }]);
  const paused = run([{ type: "pause", reason: "interrupted", at: 5000 }], listening);
  expect(paused.status).toBe("paused");
  expect(paused.paused).toBe("interrupted");
  expect(paused.current).toBe(4);
  // A failed resume re-pauses with a new reason, and the pause still counts from when it began.
  const again = run([{ type: "pause", reason: "background", at: 9000 }], paused);
  expect(again.paused).toBe("background");
  expect(recitedSpans(again, 12_000)).toEqual([[1000, 5000]]);
  const resumed = run([{ type: "resume", at: 10_000 }], again);
  expect(resumed.status).toBe("listening");
  expect(resumed.paused).toBeUndefined();
  expect(recitedSpans(resumed, 12_000)).toEqual([
    [1000, 5000],
    [10_000, 12_000],
  ]);
  expect(resumed.said).toEqual(listening.said);
});

test("an idle take doesn't pause or resume, and a paused take can stop", () => {
  expect(run([{ type: "resume", at: 1 }]).status).toBe("idle");
  const stopped = run([{ type: "start", at: 0 }, { type: "listening" }, { type: "pause", reason: "background", at: 10 }, { type: "stop" }, { type: "stopped" }]);
  expect(stopped.status).toBe("idle");
  expect(recitedSpans(stopped, 99)).toEqual([[0, 10]]);
});

test("checker ids restart per SDK session, so the same id from two sessions is two mistakes", () => {
  const s = run([
    { type: "start", at: 0 },
    { type: "checker", sessionId: "s1", event: checker("1", "confirmed"), g: 7 },
    { type: "checker", sessionId: "s2", event: checker("1", "confirmed"), g: 900 },
  ]);
  expect(s.mistakes.size).toBe(2);
  expect([...s.mistakes.values()].map((m) => [m.sessionId, m.checkerId, m.g])).toEqual([
    ["s1", "1", 7],
    ["s2", "1", 900],
  ]);
  expect(wordFlags(reduce(s, { type: "dispute", id: "s2:1" }), 7) & W.mistake).toBe(W.mistake);
});

test("Hint stops at the Quran's last word", () => {
  const s = run([{ type: "hide", on: true }, { type: "start", at: 0 }, { type: "locked", g: 9 }]);
  const hinted = reduce(s, { type: "hint", from: 10, last: 9 });
  expect(hinted).toBe(s);
  expect(reduce(s, { type: "hint", from: 8, last: 9 }).hints).toEqual(new Set([8]));
});

test("a page's mistakes count where they are, even on words that were never said", () => {
  // Page 1 is g 0..9, page 2 is g 10..19. Āyah g 4..6 was skipped: the checker confirms it at g 4.
  const page = (g: number) => (g < 10 ? 1 : 2);
  const s = run([
    { type: "hide", on: true },
    { type: "start", at: 0 },
    { type: "locked", g: 3, from: 0 },
    { type: "locked", g: 7 },
    { type: "locked", g: 9 },
    { type: "checker", sessionId: "s1", event: checker("1", "confirmed"), g: 4 },
    { type: "checker", sessionId: "s1", event: checker("2", "confirmed"), g: 15 },
  ]);
  expect(pageResults(s, page)).toEqual([
    { page: 1, words: 7, mistakes: 1 },
    { page: 2, words: 0, mistakes: 1 },
  ]);
  expect(pageResults(reduce(s, { type: "dispute", id: "s1:2" }), page)).toEqual([{ page: 1, words: 7, mistakes: 1 }]);
});

test("a take can pause while it is still starting", () => {
  const s = run([{ type: "start", at: 0 }, { type: "pause", reason: "background", at: 5 }]);
  expect(s.status).toBe("paused");
  expect(s.paused).toBe("background");
});

test("hide mode reads in order: a jump elsewhere is ignored until the tracker comes back, then the walk goes on", () => {
  const hidden = run([{ type: "hide", on: true }, { type: "start", at: 0 }]);
  // 3:29 and 3:31 both open "qul in": the tracker jumps from the reciter's place to the other āyah and back.
  const s = run(
    [
      { type: "locked", g: 100 },
      { type: "locked", g: 102 },
      { type: "locked", g: 140 },
      { type: "locked", g: 141 },
      { type: "checker", sessionId: "a", event: checker("9", "confirmed"), g: 141 },
      { type: "locked", g: 90 },
      { type: "locked", g: 104 },
      { type: "locked", g: 106 },
    ],
    hidden,
  );
  expect(s.current).toBe(106);
  expect([...s.said].sort((x, y) => x - y)).toEqual([100, 101, 102, 103, 104, 105, 106]);
  expect(s.mistakes.size).toBe(0);
});

test("outside hide mode the same jump relocates, as before", () => {
  const s = run([{ type: "start", at: 0 }, { type: "locked", g: 100 }, { type: "locked", g: 140 }]);
  expect(s.current).toBe(140);
});

test("hide mode follows a skipped āyah once the tracker walks on past it, and the skipped words stay hidden", () => {
  // Al-Baqarah 1-5 with āyah 3 (g 103..111) skipped: the tracker jumps from the end of āyah 2 to āyah 4 and walks on.
  const s = run([
    { type: "hide", on: true },
    { type: "start", at: 0 },
    { type: "locked", g: 100, from: 98 },
    { type: "locked", g: 102 },
    { type: "locked", g: 112 },
    { type: "locked", g: 114 },
    { type: "locked", g: 116 },
    { type: "locked", g: 118 },
    { type: "locked", g: 119 },
  ]);
  expect(s.current).toBe(119);
  expect(wordFlags(s, 119) & W.hidden).toBe(0);
  for (let g = 112; g <= 119; g++) expect(s.said.has(g)).toBe(true);
  for (let g = 103; g <= 111; g++) expect(wordFlags(s, g) & W.hidden).toBe(W.hidden);
});

describe("pronunciation notes", () => {
  const take = (pronunciation: boolean, ...events: CheckerEvent[]) =>
    run([{ type: "start", at: 0, pronunciation }, { type: "locked", g: 10 }, ...events.map((event, i) => ({ type: "checker" as const, sessionId: "s", event, g: 10 + i }))]);

  test("a confirmed note marks its word as a note, never as a mistake", () => {
    const s = take(true, checker("n", "confirmed", { errorClass: "ghunna" }));
    expect(wordFlags(s, 10) & W.note).toBeTruthy();
    expect(wordFlags(s, 10) & W.mistake).toBeFalsy();
  });

  test("a memorization mistake on the same word wins over a note", () => {
    const s = run(
      [
        { type: "checker", sessionId: "s", event: checker("n", "confirmed", { errorClass: "madd_natural" }), g: 10 },
        { type: "checker", sessionId: "s", event: checker("m", "confirmed"), g: 10 },
      ],
      take(true),
    );
    expect(wordFlags(s, 10) & W.mistake).toBeTruthy();
    expect(wordFlags(s, 10) & W.note).toBeFalsy();
  });

  test("an uncertain note is dropped, and a disputed one comes off the page", () => {
    const s = take(true, checker("n", "uncertain", { errorClass: "tafkheem" }), checker("k", "confirmed", { errorClass: "qalqalah" }));
    expect(s.mistakes.has("s:n")).toBe(false);
    expect(wordFlags(run([{ type: "dispute", id: "s:k" }], s), 11) & W.note).toBeFalsy();
  });

  test("the summary counts mistakes and notes apart, notes by group", () => {
    const s = take(
      true,
      checker("1", "confirmed"),
      checker("2", "confirmed", { errorClass: "consonant_qaf_kaf" }),
      checker("3", "confirmed", { errorClass: "consonant_sad_sin" }),
      checker("4", "confirmed", { errorClass: "madd_natural" }),
      checker("5", "uncertain", { errorClass: "ghunna" }),
    );
    const sum = summary(s, () => 1);
    expect(sum.mistakes).toBe(1);
    expect(sum.pronunciation).toEqual({ total: 3, byGroup: { letters: 2, madd: 1 } });
  });

  test("a take without Pronunciation Mode has no notes line, and notes never colour the memorization heatmap", () => {
    expect(summary(take(false, checker("1", "confirmed")), () => 1).pronunciation).toBeUndefined();
    const s = take(true, checker("1", "confirmed", { errorClass: "ghunna" }));
    expect(pageResults(s, () => 1)).toEqual([{ page: 1, words: 1, mistakes: 0 }]);
  });

  test("a new take keeps hide mode but takes its own pronunciation flag", () => {
    const s = run([{ type: "hide", on: true }, { type: "start", at: 0, pronunciation: true }, { type: "stopped" }, { type: "start", at: 1 }]);
    expect(s.hide).toBe(true);
    expect(s.pronunciation).toBe(false);
  });
});

test("the summary steps through a take's marked words in reading order, each word once, then round again", () => {
  const s = run([
    { type: "start", at: 0, pronunciation: true },
    { type: "checker", sessionId: "a", event: checker("1", "confirmed"), g: 40 },
    { type: "checker", sessionId: "a", event: checker("2", "confirmed"), g: 12 },
    { type: "checker", sessionId: "b", event: checker("1", "confirmed"), g: 40 }, // a second session, the same word
    { type: "checker", sessionId: "a", event: checker("3", "suspected"), g: 20 }, // not confirmed: no mark
    { type: "checker", sessionId: "a", event: checker("4", "confirmed"), g: 30 },
    { type: "dispute", id: "a:4" }, // disputed: no mark
    { type: "checker", sessionId: "a", event: checker("5", "confirmed", { errorClass: "madd_natural" }), g: 25 },
  ]);
  expect(nextMark(s, "mistake")).toEqual({ g: 12, at: 1, of: 2 });
  expect(nextMark(s, "mistake", 12)).toEqual({ g: 40, at: 2, of: 2 });
  expect(nextMark(s, "mistake", 40)).toEqual({ g: 12, at: 1, of: 2 });
  expect(nextMark(s, "madd")).toEqual({ g: 25, at: 1, of: 1 });
  expect(nextMark(s, "ghunna")).toBeUndefined();
});

test("a word the summary sends the view to is flagged until it gets there, and a new take forgets it", () => {
  const s = run([{ type: "start", at: 0 }, { type: "reveal", g: 12 }]);
  expect(wordFlags(s, 12) & W.reveal).toBeTruthy();
  expect(wordFlags(s, 13) & W.reveal).toBeFalsy();
  expect(wordFlags(run([{ type: "reveal" }], s), 12) & W.reveal).toBeFalsy();
  expect(run([{ type: "start", at: 1 }], s).reveal).toBeUndefined();
});

test("the word the summary's card is about stays boxed once the view is there, until the card closes", () => {
  const s = run([{ type: "start", at: 0 }, { type: "point", g: 12 }, { type: "reveal", g: 12 }, { type: "reveal" }]);
  expect(wordFlags(s, 12) & W.pointed).toBeTruthy();
  expect(wordFlags(s, 12, true) & W.pointed).toBeFalsy();
  const next = run([{ type: "point", g: 40 }], s);
  expect([wordFlags(next, 12) & W.pointed, wordFlags(next, 40) & W.pointed]).toEqual([0, W.pointed]);
  expect(run([{ type: "point" }], next).pointed).toBeUndefined();
  expect(run([{ type: "start", at: 1 }], next).pointed).toBeUndefined();
});

describe("mistake alerts", () => {
  const owed = (id: string, extra: Partial<CheckerEvent> = {}) => checker(id, "suspected", { errorClass: "omitted_word", ...extra });
  const at = (event: CheckerEvent, g = 7): ReciteAction => ({ type: "checker", sessionId: "s", event, g });

  test("an owed omission shows and counts before it is confirmed, and goes when the reader says it after all", () => {
    let s = run([{ type: "start", at: 0 }, at(owed("1")), at(owed("1", { due: true }))]);
    expect(s.mistakes.get("s:1")?.state).toBe("due");
    expect(wordFlags(s, 7) & W.mistake).toBe(W.mistake);
    expect(summary(s, () => 1).mistakes).toBe(1);
    expect(nextMark(s, "mistake")).toEqual({ g: 7, at: 1, of: 1 });
    // A later suspected re-send without `due` keeps it owed.
    s = reduce(s, at(owed("1")));
    expect(s.mistakes.get("s:1")?.state).toBe("due");
    expect(wordFlags(reduce(s, at(checker("1", "resolved", { errorClass: "omitted_word" }))), 7) & W.mistake).toBe(0);
    expect(reduce(s, at(checker("1", "uncertain", { errorClass: "omitted_word" }))).mistakes.size).toBe(0);
  });

  test("a mistake alerts once, when it first shows; an owed word later confirmed is not news", () => {
    let s = run([{ type: "start", at: 0 }, at(owed("1"))]);
    expect(s.alert).toBeUndefined();
    s = reduce(s, at(owed("1", { due: true })));
    expect(s.alert).toEqual({ id: "s:1", g: 7 });
    s = reduce(s, { type: "alert" });
    expect(s.alert).toBeUndefined();
    s = reduce(s, at(checker("1", "confirmed", { errorClass: "omitted_word" })));
    expect(s.alert).toBeUndefined();
    s = reduce(s, at(checker("2", "suspected"), 9));
    s = reduce(s, at(checker("2", "confirmed"), 9));
    expect(s.alert).toEqual({ id: "s:2", g: 9 });
    expect(reduce(s, { type: "start", at: 1 }).alert).toBeUndefined();
    // Taken down before the reader was told: nothing to tell.
    s = reduce(s, at(owed("3", { due: true }), 11));
    expect(s.alert).toEqual({ id: "s:3", g: 11 });
    expect(reduce(s, at(checker("3", "resolved", { errorClass: "omitted_word" }), 11)).alert).toBeUndefined();
    expect(reduce(s, at(checker("3", "uncertain", { errorClass: "omitted_word" }), 11)).alert).toBeUndefined();
  });

  test("a confirmed v5 pronunciation note alerts the banner, but stays quiet in Teacher mode: underlined and counted, no card, no hold", () => {
    const note = at(checker("n", "confirmed", { errorClass: "ghunna" }));
    expect(run([{ type: "start", at: 0, pronunciation: true }, { type: "listening" }, note]).alert).toEqual({ id: "s:n", g: 7 });
    const s = run([{ type: "start", at: 0, pronunciation: true, teacher: true }, { type: "listening" }, note]);
    expect(s.alert).toBeUndefined();
    expect(s.hold).toBeUndefined();
    expect(wordFlags(s, 7) & W.note).toBe(W.note);
    expect(summary(s, () => 1).pronunciation).toEqual({ total: 1, byGroup: { ghunna: 1 } });
    // A memorization mistake in the same take still alerts and holds.
    const mistake = reduce(s, at(checker("w", "confirmed"), 9));
    expect(mistake.alert).toEqual({ id: "s:w", g: 9 });
    expect(mistake.hold).toMatchObject({ id: "s:w", g: 9 });
  });

  test("hide mode uncovers a word with a mistake instead of hiding it", () => {
    const s = run([{ type: "hide", on: true }, { type: "start", at: 0 }, { type: "locked", g: 2, from: 0 }, { type: "locked", g: 5 }, at(owed("1", { due: true }), 3)]);
    expect(wordFlags(s, 3)).toBe(W.said | W.mistake);
    // A skipped word the tracker never passed.
    const skipped = run([{ type: "hide", on: true }, { type: "start", at: 0 }, { type: "locked", g: 2, from: 0 }, at(owed("1", { due: true }), 4)]);
    expect(wordFlags(skipped, 4)).toBe(W.mistake | W.uncovered);
    expect(wordFlags(skipped, 5)).toBe(W.hidden);
    // A hint passes over the uncovered word to the next hidden one.
    expect(reduce(skipped, { type: "hint", from: 3, last: 100 }).hints).toEqual(new Set([3]));
    expect(reduce(skipped, { type: "hint", from: 4, last: 100 }).hints).toEqual(new Set([5]));
  });

  test("disputing the alerted mistake takes its card down", () => {
    const s = run([{ type: "start", at: 0 }, at(checker("1", "suspected"), 9), at(checker("1", "confirmed"), 9)]);
    expect(s.alert).toEqual({ id: "s:1", g: 9 });
    expect(reduce(s, { type: "dispute", id: "s:1" }).alert).toBeUndefined();
  });
});

/**
 * Teacher mode. The lock sequences are the SDK's own, replayed on Al-Mulk 67:1–4 with a wrong word spliced in at 67:2:3
 * (here g 12; g 10 is 67:2:1): the checker says nothing on a retry, right or wrong, and a wrong retry restarts the
 * tracker's span after the word.
 */
describe("teacher mode", () => {
  const at = (event: CheckerEvent, g: number) => ({ type: "checker" as const, sessionId: "s", event, g });
  const lock = (g: number, from?: number): ReciteAction => ({ type: "locked", g, from });
  /** A take that has read 67:2 up to word 5 and has a wrong word confirmed at word 3, held. */
  const held = () =>
    run([
      { type: "start", at: 0, teacher: true },
      { type: "listening" },
      lock(10, 0),
      lock(11, 0),
      lock(12, 0),
      lock(14, 13),
      lock(13, 0),
      lock(14, 0),
      at(checker("w", "suspected"), 12),
      at(checker("w", "confirmed"), 12),
    ]);

  test("a memorization mistake holds the reader as it shows, and its attempt plays back first", () => {
    const s = held();
    expect(s.hold).toEqual({ id: "s:w", g: 12, phase: "play", at: 14, retry: false, tries: 0 });
    expect(reduce(s, { type: "heard", id: "s:w" }).hold?.phase).toBe("listen");
    // Off by default, and never for a pronunciation note.
    expect(run([{ type: "start", at: 0 }, { type: "listening" }, at(checker("w", "confirmed"), 12)]).hold).toBeUndefined();
    const note = run([{ type: "start", at: 0, teacher: true, pronunciation: true }, { type: "listening" }, at(checker("n", "confirmed", { errorClass: "ghunna" }), 12)]);
    expect(note.hold).toBeUndefined();
  });

  test("a skip holds the reader straight at the retry, with no attempt to play back; a wrong word plays first", () => {
    const owed = (id: string, errorClass: CheckerEvent["errorClass"]) => at(checker(id, "suspected", { errorClass, due: true }), 12);
    const reading = [{ type: "start", at: 0, teacher: true }, { type: "listening" }, lock(10, 0), lock(14, 13), lock(16, 13)] as ReciteAction[];
    for (const errorClass of ["omitted_word", "skipped_passage"] as const) {
      let s = run([...reading, owed("o", errorClass)]);
      expect(s.hold).toEqual({ id: "s:o", g: 12, phase: "listen", at: 16, retry: false, tries: 0 });
      // Going back to the skipped word and reading on past it lets go, as for any hold.
      s = run([lock(11, 10), lock(12, 10), lock(14, 10)], s);
      expect(s.hold).toBeUndefined();
    }
    for (const errorClass of ["wrong_word", "added_word"] as const) {
      expect(run([...reading, at(checker("w", "confirmed", { errorClass }), 12)]).hold?.phase).toBe("play");
    }
  });

  test("reading on past the word is no retry: the hold stays", () => {
    const s = run([lock(15, 0), lock(16, 0), lock(20, 0)], held());
    expect(s.hold).toMatchObject({ id: "s:w", retry: false, tries: 0, at: 20 });
  });

  test("going back and saying the word right, the span unbroken over it, lets go", () => {
    // 67:3:1, 67:3:2 (the tracker places "alladhī khalaqa" at 67:3 first), then back to 67:2:3 with its span from 67:2:1.
    let s = run([lock(20, 0), lock(25, 25), lock(26, 25), lock(12, 10), lock(13, 10)], held());
    expect(s.hold).toMatchObject({ retry: true, tries: 0 });
    s = reduce(s, lock(14, 10));
    expect(s.hold).toBeUndefined();
    expect(s.review.size).toBe(0);
  });

  test("a retry whose span restarts after the word failed; three of them give up", () => {
    // A wrong retry from 67:1:8: back, through the word, then the span restarts at 67:2:4.
    const wrong = [lock(8, 7), lock(10, 7), lock(12, 7), lock(14, 13), lock(13, 7), lock(15, 7), lock(25, 7)];
    let s = run(wrong, held());
    expect(s.hold).toMatchObject({ retry: false, tries: 1, phase: "play" });
    s = run(wrong, s);
    expect(s.hold).toMatchObject({ tries: 2 });
    s = run(wrong, s);
    expect(s.hold).toMatchObject({ tries: 3, phase: "gaveUp" });
    // Given up, a right pass changes nothing; the note closing keeps the word for review.
    expect(run([lock(10, 10), lock(12, 10), lock(14, 10)], s).hold?.phase).toBe("gaveUp");
    s = reduce(s, { type: "skip" });
    expect(s.hold).toBeUndefined();
    expect(s.review).toEqual(new Set(["s:w"]));
  });

  test("a new finding at the word during a retry fails it", () => {
    const s = run([lock(10, 10), at(checker("again", "suspected", { occurrence: 2 }), 12)], held());
    expect(s.hold).toMatchObject({ retry: false, tries: 1 });
  });

  test("an owed word said after all (resolved) lets go", () => {
    const owed = (state: CheckerEvent["state"], due?: true) => at(checker("o", state, { errorClass: "omitted_word", ...(due ? { due } : {}) }), 12);
    let s = run([{ type: "start", at: 0, teacher: true }, { type: "listening" }, lock(10, 0), lock(14, 13), lock(16, 13), owed("suspected"), owed("suspected", true)]);
    expect(s.hold).toMatchObject({ id: "s:o", g: 12, phase: "listen" });
    s = reduce(s, owed("resolved"));
    expect(s.hold).toBeUndefined();
    expect(s.review.size).toBe(0);
  });

  test("Teacher sends an omission first confirmed during Stop to review, without a live retry", () => {
    const finish = (teacher: boolean) => run([
      { type: "start", at: 0, teacher },
      { type: "listening" },
      lock(14, 10),
      { type: "stop" },
      at(checker("o", "confirmed", { errorClass: "omitted_word" }), 12),
      at(checker("p", "confirmed", { errorClass: "ghunna" }), 13),
      { type: "stopped" },
    ]);
    const s = finish(true);
    expect(s.hold).toBeUndefined();
    expect(summary(s, () => 1).review).toBe(1);
    expect(nextMark(s, "review")).toEqual({ g: 12, at: 1, of: 1 });
    expect(summary(reduce(s, { type: "dispute", id: "s:o" }), () => 1).review).toBe(0);
    expect(summary(finish(false), () => 1).review).toBe(0);
  });

  test("Skip, or a stop while held, keeps the mistake for review, listed in the summary; a dispute just lets go", () => {
    const skipped = reduce(held(), { type: "skip" });
    expect(skipped.review).toEqual(new Set(["s:w"]));
    expect(summary(skipped, () => 1).review).toBe(1);
    expect(nextMark(skipped, "review")).toEqual({ g: 12, at: 1, of: 1 });
    const stopped = run([{ type: "stop" }, { type: "stopped" }], held());
    expect(stopped.hold).toBeUndefined();
    expect(stopped.review).toEqual(new Set(["s:w"]));
    const disputed = reduce(held(), { type: "dispute", id: "s:w" });
    expect(disputed.hold).toBeUndefined();
    expect(summary(disputed, () => 1).review).toBe(0);
  });

  test("one hold at a time: a mistake elsewhere while held alerts but doesn't take over", () => {
    const s = reduce(held(), at(checker("x", "confirmed"), 30));
    expect(s.alert).toEqual({ id: "s:x", g: 30 });
    expect(s.hold?.id).toBe("s:w");
  });

  test("hide mode's forward-only place ignores the retry's steps back, and the hold still sees them", () => {
    const s = run([{ type: "hide", on: true }, lock(10, 10), lock(12, 10)], held());
    expect(s.current).toBe(14);
    expect(s.hold).toMatchObject({ retry: true, at: 12 });
    expect(reduce(s, lock(14, 10)).hold).toBeUndefined();
  });
});

describe("what a take says about the reader's memory", () => {
  const hidden: ReciteAction[] = [{ type: "hide", on: true }, { type: "start", at: 0 }, { type: "locked", g: 3, from: 0 }];
  const found = (id: string, g: number, extra: Partial<CheckerEvent> = {}): ReciteAction => ({ type: "checker", sessionId: "s", event: checker(id, "confirmed", extra), g });
  /** Every skip here is three words long. */
  const results = (actions: ReciteAction[], from?: ReciteState) => recall(run(actions, from), (g) => g + 2);

  test("the words said are right but for the missed ones, and a skip covers its whole passage", () => {
    expect(results([...hidden, found("a", 1), found("b", 4, { errorClass: "skipped_passage" }), { type: "locked", g: 7 }])).toEqual({
      right: [0, 2, 3, 7],
      missed: [{ from: 1, to: 1, error: "wrong_word" }, { from: 4, to: 6, error: "skipped_passage" }],
    });
  });

  test("nothing recited or found with the text visible counts, on either side of hide mode", () => {
    const seen = run([{ type: "hide", on: false }, { type: "start", at: 0 }, { type: "locked", g: 3, from: 0 }, found("a", 2)]);
    expect(recall(seen, (g) => g)).toEqual({ right: [], missed: [] });
    const both = run([{ type: "hide", on: true }, { type: "locked", g: 5 }, found("b", 5), { type: "hide", on: false }, { type: "locked", g: 7 }, found("b", 5), found("c", 7)], seen);
    expect(recall(both, (g) => g)).toEqual({ right: [4], missed: [{ from: 5, to: 5, error: "wrong_word" }] });
  });

  test("a disputed mistake, one taken back and a pronunciation note leave the word right", () => {
    const s = run([...hidden, found("a", 1), { type: "dispute", id: "s:a" }, found("b", 2), found("n", 3, { errorClass: "ghunna" })]);
    const back = reduce(s, { type: "checker", sessionId: "s", event: checker("b", "resolved"), g: 2 });
    expect(recall(back, (g) => g)).toEqual({ right: [0, 1, 2, 3], missed: [] });
  });

  test("a word shown as a hint is neither right nor missed", () => {
    expect(results([...hidden, { type: "hint", from: 4, last: 100 }, { type: "locked", g: 5 }]).right).toEqual([0, 1, 2, 3, 5]);
  });

  test("saying the word right after all, in the same take, doesn't undo the miss", () => {
    const s = run([{ type: "hide", on: true }, { type: "start", at: 0, teacher: true }, { type: "listening" }, { type: "locked", g: 3, from: 0 }, found("a", 4)]);
    const retried = run([{ type: "locked", g: 5, from: 4 }, { type: "locked", g: 6, from: 4 }], reduce(s, { type: "locked", g: 2 }));
    expect(retried.hold).toBeUndefined();
    expect(recall(retried, (g) => g)).toEqual({ right: [0, 1, 2, 3, 5, 6], missed: [{ from: 4, to: 4, error: "wrong_word" }] });
  });
});

test("the store keeps the live tracker state: a new take clears it, the stop keeps it for the outcome", () => {
  let s = run([{ type: "start", at: 0 }, { type: "tracker", state: "acquiring" }]);
  expect(s.tracker).toBe("acquiring");
  expect(reduce(s, { type: "tracker", state: "acquiring" })).toBe(s);
  s = run([{ type: "tracker", state: "lost" }, { type: "stop" }, { type: "stopped" }], s);
  expect(s.tracker).toBe("lost");
  expect(reduce(s, { type: "start", at: 1 }).tracker).toBeUndefined();
});
