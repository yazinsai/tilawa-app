/* eslint-disable @typescript-eslint/no-require-imports -- each launch loads the database module afresh */
import { DatabaseSync } from "node:sqlite";
import { quran } from "../../quran/data";
import { forgetMiss, levelOf, missesOf, pageHistory, pageLevels, repeats, saveRecall, SESSIONS, toClear } from "../recall";

const right = false;
const missed = true;

describe("the rule", () => {
  test.each([
    // Latest session first.
    ["never missed", [right, right], 0, 0],
    ["missed once, just now", [missed], 2, 3],
    ["then right once", [right, missed], 1, 2],
    ["right twice", [right, right, missed], 1, 1],
    ["right three times: cleared", [right, right, right, missed], 0, 0],
    ["missed twice running", [missed, missed], 3, 5],
    ["missed again after one right", [missed, right, missed], 3, 5],
    ["missed twice, then right once", [right, missed, missed], 2, 4],
    ["missed every time", Array<boolean>(20).fill(missed), 3, 6],
  ])("%s", (_name, sessions, level, more) => {
    expect(levelOf(sessions)).toBe(level);
    expect(toClear(sessions)).toBe(more);
  });

  test("a word missed in several sessions never stands out less than one missed once as recently", () => {
    for (let mask = 1; mask < 1 << 8; mask++) {
      const sessions = Array.from({ length: 8 }, (_, i) => !!(mask & (1 << i)));
      const latest = sessions.indexOf(missed);
      expect(levelOf(sessions)).toBeGreaterThanOrEqual(levelOf(sessions.map((_, i) => i === latest)));
    }
  });

  test("each session with the word right marks it less, or the same, until it clears", () => {
    let sessions = [missed, right, missed, missed];
    for (let level = levelOf(sessions); level; level = levelOf(sessions)) {
      sessions = [right, ...sessions];
      expect(levelOf(sessions)).toBeLessThanOrEqual(level);
      expect(sessions.length).toBeLessThan(SESSIONS);
    }
  });
});

const [first, last] = quran.pageRange(50);
const words = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test("a word's results are its own sessions, latest first, and words never missed carry none", () => {
  saveRecall(1, { right: words(first, first + 9), missed: [] });
  saveRecall(2, { right: [first, first + 1, first + 4], missed: [{ from: first + 2, to: first + 3, error: "omitted_word" }] });
  saveRecall(3, { right: words(first, first + 2), missed: [] });
  const page = pageHistory(50);
  expect([...page.keys()]).toEqual([first + 2, first + 3]);
  // The last session went no further than the first of them.
  expect(page.get(first + 2)!.map((r) => [r.at, r.error])).toEqual([[3, undefined], [2, "omitted_word"], [1, undefined]]);
  expect(missesOf(page.get(first + 3)!)).toEqual([missed, right]);
  expect([...pageLevels(50)]).toEqual([[first + 2, 1], [first + 3, 2]]);
});

test("saving a session again replaces it, and a mistake taken out leaves every word it covered, on both pages", () => {
  const skip = { from: last - 1, to: last + 2, error: "skipped_passage" as const };
  saveRecall(10, { right: [last - 2], missed: [skip] });
  expect([pageLevels(50).has(last), pageLevels(51).has(last + 2), pageLevels(51).has(last + 3)]).toEqual([true, true, false]);
  forgetMiss(10, skip.from);
  expect([pageLevels(50).has(last), pageLevels(51).size]).toEqual([false, 0]);
  saveRecall(10, { right: [last - 2], missed: [skip] });
  saveRecall(10, { right: [last - 2], missed: [] });
  expect(pageLevels(51).size).toBe(0);
});

test("a wrong word and a skip found at the same word mark the whole passage, whichever came first", () => {
  const [a] = quran.pageRange(300);
  const word = { from: a, to: a, error: "wrong_word" as const };
  const skip = { from: a, to: a + 7, error: "skipped_passage" as const };
  for (const [at, missed] of [[40, [word, skip]], [41, [skip, word]]] as const) {
    saveRecall(at, { right: [a + 8], missed: [...missed] });
    expect([...pageLevels(300).keys()]).toEqual(words(a, a + 7));
    expect(pageHistory(300).get(a)![0]).toEqual({ at, error: "skipped_passage", finding: a });
    forgetMiss(at, a);
    expect(pageLevels(300).size).toBe(0);
  }
});

test("a missed word keeps its mark however often the rest of its page is recited without it", () => {
  const [a, b] = quran.pageRange(400);
  saveRecall(30, { right: words(a, b - 1), missed: [{ from: b, to: b, error: "wrong_word" }] });
  for (let at = 31; at < 31 + 2 * SESSIONS; at++) saveRecall(at, { right: words(a, a + 20), missed: [] });
  expect([...pageLevels(400)]).toEqual([[b, 2]]);
});

test("mistakes that keep coming back: missed twice or more and still marked, passages whole, the strongest first", () => {
  const [a, b] = quran.pageRange(300);
  const skip = { from: b - 1, to: b + 2, error: "skipped_passage" as const };
  const word = (g: number) => ({ from: g, to: g, error: "wrong_word" as const });
  // The passage over the page end is missed twice running; `a + 5` twice with a right one between; `a + 9` once.
  saveRecall(101, { right: words(a, a + 4), missed: [word(a + 5), word(a + 9)] });
  saveRecall(102, { right: words(a, a + 9), missed: [skip] });
  saveRecall(103, { right: words(a, a + 4), missed: [word(a + 5), skip] });
  saveRecall(104, { right: [a + 5], missed: [] });
  expect(repeats()).toEqual([
    { from: b - 1, to: b + 2, missed: 2, sessions: 2, level: 3 },
    { from: a + 5, to: a + 5, missed: 2, sessions: 4, level: 2 },
  ]);
  for (let at = 105; at < 112; at++) saveRecall(at, { right: words(a, b + 2), missed: [] });
  expect(repeats()).toEqual([]);
});

/** The app starting over the database `file`, as `expo-sqlite` would open it. */
function launch(file: DatabaseSync) {
  type Param = string | number | null;
  let recall!: typeof import("../recall");
  let progress!: typeof import("..");
  jest.isolateModules(() => {
    jest.doMock("expo-sqlite", () => ({
      openDatabaseSync: () => ({
        execSync: (sql: string) => file.exec(sql),
        withTransactionSync: (task: () => void) => task(),
        runSync: (sql: string, ...p: Param[]) => file.prepare(sql).run(...p),
        getAllSync: (sql: string, ...p: Param[]) => file.prepare(sql).all(...p),
        getEachSync: (sql: string, ...p: Param[]) => file.prepare(sql).iterate(...p),
        getFirstSync: (sql: string, ...p: Param[]) => file.prepare(sql).get(...p) ?? null,
      }),
    }));
    recall = require("../recall");
    progress = require("..");
  });
  jest.dontMock("expo-sqlite");
  return { recall, progress };
}

test("a database from before the history keeps everything it held, and the history survives a restart", () => {
  const file = new DatabaseSync(":memory:");
  // The tables of 1.2.8.
  file.exec(`
CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE progress_days (day TEXT PRIMARY KEY NOT NULL, read_ms INTEGER NOT NULL DEFAULT 0, recite_ms INTEGER NOT NULL DEFAULT 0);
CREATE TABLE pages_seen (khatma INTEGER NOT NULL, page INTEGER NOT NULL, recited INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (khatma, page));
CREATE TABLE memorization_results (page INTEGER PRIMARY KEY NOT NULL, mistakes INTEGER NOT NULL, words INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE bookmarks (page INTEGER PRIMARY KEY NOT NULL, at INTEGER NOT NULL);
INSERT INTO settings VALUES ('khatma', '2'), ('lastPage', '50');
INSERT INTO progress_days VALUES ('2026-12-01', 60000, 120000);
INSERT INTO pages_seen VALUES (2, 50, 1, 5);
INSERT INTO memorization_results VALUES (50, 2, 100, 5);
INSERT INTO bookmarks VALUES (50, 5);`);
  const kept = (p: typeof import("..")) => [p.lastRead(), p.khatmaPages(), p.heatmap()[49], p.bookmarks(), p.days("2026-12-01").get("2026-12-01")];
  const before = [{ page: 50 }, 1, "few", [50], { day: "2026-12-01", readMs: 60000, reciteMs: 120000 }];
  const updated = launch(file);
  expect(kept(updated.progress)).toEqual(before);
  expect(updated.recall.pageLevels(50).size).toBe(0);
  updated.recall.saveRecall(20, { right: [first], missed: [{ from: first + 1, to: first + 1, error: "wrong_word" }] });
  const again = launch(file);
  expect(kept(again.progress)).toEqual(before);
  expect([...again.recall.pageLevels(50)]).toEqual([[first + 1, 2]]);
});
