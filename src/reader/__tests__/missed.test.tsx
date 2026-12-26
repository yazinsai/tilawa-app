import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { forgetMiss, saveRecall } from "../../progress/recall";
import { quran } from "../../quran/data";
import { reciteStore } from "../../recite/store";
import { setSettings } from "../../ui/settings";
import { palettes } from "../../ui/theme";
import { MissedMark, MissedSheet } from "../missed";
import { MushafPage } from "../PageView";
import { Word } from "../Word";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

const c = palettes.light;
const [first] = quran.pageRange(562);
const at = (day: number) => new Date(2026, 11, day, 12).getTime();

beforeEach(async () => {
  setSettings({ lang: "en", missed: true, missedInHide: false });
  reciteStore.dispatch({ type: "hide", on: false });
});

test("the mark is taller the more a word was missed, so its strength doesn't rest on colour", async () => {
  const heights = [];
  for (const level of [1, 2, 3] as const) {
    await render(<MissedMark level={level} color={c.missed} />);
    const mark = screen.toJSON() as unknown as { props: { style: { height: string } } };
    heights.push(parseFloat(StyleSheet.flatten(mark.props.style)!.height));
    await screen.unmount();
  }
  expect(heights[0]).toBeLessThan(heights[1]);
  expect(heights[1]).toBeLessThan(heights[2]);
});

test("a marked word opens its history, but not while hide mode hides it", async () => {
  const onMistake = jest.fn();
  reciteStore.dispatch({ type: "hide", on: true });
  await render(<Word g={5} text="raheem" size={28} lineHeight={60} c={c} missed={2} missedHint="Missed before" onMistake={onMistake} />);
  expect(screen.queryByRole("button", { includeHiddenElements: true })).toBeNull();
  await act(async () => reciteStore.dispatch({ type: "hide", on: false }));
  const button = screen.getByRole("button");
  expect(button.props.accessibilityHint).toBe("Missed before");
  await act(async () => button.props.onPress());
  expect(onMistake).toHaveBeenCalledWith(5);
});

test("a page marks its missed words, off in hide mode unless asked and off with the setting, which keeps the history", async () => {
  saveRecall(at(1), { right: [first], missed: [{ from: first + 1, to: first + 2, error: "wrong_word" }] });
  const frame = { width: 400, height: 860, top: 60, bottom: 90 };
  await render(<MushafPage page={562} frame={frame} c={c} onMistake={() => {}} />);
  const marks = () => screen.queryAllByRole("button").length;
  const boxes = () => JSON.stringify(screen.toJSON()).split(c.missed).length - 1;
  expect([marks(), boxes()]).toEqual([2, 2]);
  await act(async () => reciteStore.dispatch({ type: "hide", on: true }));
  expect(boxes()).toBe(0);
  await act(async () => setSettings({ missedInHide: true }));
  expect(boxes()).toBe(2);
  await act(async () => {
    reciteStore.dispatch({ type: "hide", on: false });
    setSettings({ missed: false });
  });
  expect(boxes()).toBe(0);
  await act(async () => setSettings({ missed: true }));
  expect(boxes()).toBe(2);
});

test("the sheet says how often, when and how, and what clears it; a wrong flag comes out", async () => {
  const g = first + 20;
  saveRecall(at(10), { right: [], missed: [{ from: g, to: g, error: "wrong_word" }] });
  saveRecall(at(11), { right: [], missed: [{ from: g - 1, to: g + 3, error: "skipped_passage" }] });
  saveRecall(at(12), { right: [g], missed: [] });
  const onDispute = jest.fn();
  await render(<MissedSheet g={g} onClose={() => {}} onDispute={onDispute} />);
  expect(screen.getByText(quran.wordText(g))).toBeTruthy();
  for (const [label, n] of [["Sessions", 3], ["Missed", 2], ["Right to clear", 4]] as const) {
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText(String(n))).toBeTruthy();
  }
  expect(screen.getByText("Dec 11, 2026")).toBeTruthy();
  expect(screen.getByText("A passage was skipped")).toBeTruthy();
  expect(screen.getByText("A different word")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("That wasn't a mistake: Dec 11, 2026"));
  expect(onDispute).toHaveBeenCalledWith({ at: at(11), error: "skipped_passage", finding: g - 1 });
  await act(async () => forgetMiss(at(11), g - 1));
  expect(screen.queryByText("A passage was skipped")).toBeNull();
  expect(screen.getByText("A different word")).toBeTruthy();
});
