import type { CheckerEvent, ErrorClass } from "@tilawa/core";
import { act, render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet } from "react-native";
import { quran } from "../../quran/data";
import { reciteStore } from "../../recite/store";
import { fonts, palettes } from "../../ui/theme";
import { tajweedColor, tajweedPieces, tajweedText } from "../tajweed";
import { Word } from "../Word";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));

const G = quran.gOf({ surah: 1, ayah: 7, word: 1 })!; // صِرَٰطَ: two heavy runs around a plain long alif
const text = quran.wordText(G);
const word = (tajweed?: "light" | "dark") => <Word g={G} text={text} size={28} lineHeight={60} c={palettes.light} onMistake={() => {}} hiddenMistake="hidden" tajweed={tajweed} />;
type Node = { props: { style?: object }; children: (Node | string)[] | null };
const colours = (n: Node | string): unknown[] => (typeof n === "string" ? [] : [(StyleSheet.flatten(n.props.style) as { color?: string } | undefined)?.color, ...(n.children ?? []).flatMap(colours)].filter(Boolean));
const drawn = () => colours(screen.toJSON() as unknown as Node);
const flagged = (errorClass: ErrorClass): CheckerEvent => ({ type: "checker", v: 1, id: errorClass, timeMs: 0, state: "confirmed", errorClass, location: { surah: 1, ayah: 7, word: 1 }, confidence: 1 });
const heavy = tajweedColor("light", "h");

beforeEach(() => {
  reciteStore.dispatch({ type: "hide", on: false });
  reciteStore.dispatch({ type: "start", at: 0, pronunciation: true });
});

test("off, a word is one plain text; on, its letters take their rule's colour and read the same", async () => {
  const { rerender } = await render(word());
  expect(drawn()).toEqual([palettes.light.ink]);
  await rerender(word("light"));
  expect(drawn()).toEqual([palettes.light.ink, heavy, heavy]);
  expect(screen.getByText(text)).toBeTruthy();
});

test("hide mode shows nothing of a word's colours", async () => {
  reciteStore.dispatch({ type: "hide", on: true });
  await render(word("light"));
  expect(drawn()).not.toContain(heavy);
  expect(screen.getByText(text, { includeHiddenElements: true })).toBeTruthy(); // one plain clear text, still laid out
  expect(drawn()).toHaveLength(1);
});

test.each(["wrong_word", "ghunna"] as ErrorClass[])("a word marked %s keeps its own colour", async (errorClass) => {
  await render(word("light"));
  expect(drawn()).toContain(heavy);
  await act(async () => reciteStore.dispatch({ type: "checker", sessionId: "s", event: flagged(errorClass), g: G }));
  expect(drawn()).toEqual([palettes.light.ink]);
});

test("the word being recited, then the word said, take the recitation's colours", async () => {
  await render(word("light"));
  await act(async () => reciteStore.dispatch({ type: "locked", g: G }));
  expect(drawn()).not.toContain(heavy);
  await act(async () => reciteStore.dispatch({ type: "locked", g: G + 1 }));
  expect(drawn()).toEqual([palettes.light.said]);
});

test("on Android a coloured word stays one text, in the font that colours it", async () => {
  const prev = Platform.OS;
  Platform.OS = "android";
  try {
    await render(word("dark"));
    const node = screen.getByLabelText(text);
    expect((StyleSheet.flatten(node.props.style) as { fontFamily: string }).fontFamily).toBe(fonts.tajweed.dark);
    expect(drawn()).toEqual([palettes.light.ink]); // the colours are the font's
    expect(screen.getByText(new RegExp(tajweedText(tajweedPieces(G)!)))).toBeTruthy();
  } finally {
    Platform.OS = prev;
  }
});
