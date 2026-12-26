import { render, screen } from "@testing-library/react-native";
import { getLocales } from "expo-localization";
import { MistakeSheet, SummarySheet } from "../../reader/sheets";
import type { Mistake } from "../../recite/state";
import { langOf, strings, syncDirection } from "../i18n";
import { fr, frOne } from "../i18n.fr";
import { setSettings } from "../settings";

jest.mock("expo-localization", () => ({ getLocales: jest.fn(() => [{ languageCode: "en" }]) }));
jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../../reports", () => ({ reportsAvailable: true }));

/** Every key path down to a string or a function, with what is there. */
const leaves = (o: object, at = ""): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? leaves(v, `${at}${k}.`) : [[`${at}${k}`, v] as [string, unknown]]));

const english = (setSettings({ lang: "en" }), strings());
const paths = (o: object) => leaves(o).map(([path]) => path).sort();

// Fails when a string is added in English only: add it to i18n.fr.ts (the app shows the English one meanwhile).
test("French has every string English has, and no other", () => {
  expect(paths(fr)).toEqual(paths(english));
});

test("no French text is empty, and every function keeps what it is given", () => {
  for (const [path, value] of leaves(fr)) {
    // `term` is the Arabic name printed beside a group; every other string must say something.
    const args = typeof value === "function" ? Array.from({ length: value.length }, (_, i) => `«${i}»`) : [];
    const text = typeof value === "function" ? (value as (...a: string[]) => string)(...args) : (value as string);
    expect([path, text.trim()]).not.toEqual([path, ""]);
    for (const arg of args) expect(text).toContain(arg);
  }
  for (const label of Object.values(frOne)) expect(label.trim()).toBeTruthy();
});

test("French punctuation never breaks away from its word", () => {
  for (const [path, value] of leaves(fr)) {
    const text = typeof value === "function" ? (value as (...a: string[]) => string)("1", "2", "3") : (value as string);
    expect([path, / [:;?!»]|« /.test(text)]).toEqual([path, false]);
  }
});

test("each French letter tip is about its own letter", () => {
  for (const [letter, tip] of Object.entries(fr.letterTips!)) expect(tip!.startsWith(letter)).toBe(true);
});

test.each([
  ["fr", "fr"], // fr-FR, fr-CH, fr-CA all report "fr"
  ["ar", "ar"],
  ["en", "en"],
  ["de", "en"],
  [null, "en"],
])("the system setting on a %s phone shows %s", (code, lang) => {
  jest.mocked(getLocales).mockReturnValueOnce([{ languageCode: code } as ReturnType<typeof getLocales>[number]]);
  expect(langOf("system")).toBe(lang);
});

test("French stays left to right", () => {
  expect(syncDirection("fr")).toBe(false);
});

test.each([
  [0, "Mot récité", "Faute", "Indice"],
  [1, "Mot récité", "Faute", "Indice"],
  [2, "Mots récités", "Fautes", "Indices"],
])("the summary labels a count of %i", async (n, words, mistakes, hints) => {
  setSettings({ lang: "fr" });
  await render(<SummarySheet summary={{ words: n, mistakes: n, hints: n, review: 0, pages: [1], hide: true, pronunciation: undefined }} onClose={() => {}} onReportMissed={() => {}} onShow={() => {}} />);
  for (const label of [words, mistakes, hints]) expect(screen.getByText(label)).toBeTruthy();
});

test("a madd held part of a count is written with a decimal comma", async () => {
  setSettings({ lang: "fr" });
  const note: Mistake = { id: "s:1", sessionId: "s", checkerId: "1", g: 2, state: "confirmed", errorClass: "madd_natural", timeMs: 0, madd: { held: 2.5, expected: { min: 4, max: 5 }, direction: "short" } as Mistake["madd"] };
  await render(<MistakeSheet mistake={note} onClose={() => {}} onDispute={() => {}} />);
  expect(screen.getByText("~2,5")).toBeTruthy();
});
