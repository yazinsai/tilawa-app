import { fireEvent, render, screen } from "@testing-library/react-native";
import * as player from "../../qari";
import type { Hearing } from "../../qari";
import type { Mistake } from "../../recite/state";
import { getSettings, setSettings } from "../../ui/settings";
import { QariSettings } from "../qari";
import { MistakeSheet } from "../sheets";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null, Rect: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../../qari", () => ({ hearWord: jest.fn(), stopHearing: jest.fn(), useHearing: jest.fn() }));

const { hearWord, stopHearing, useHearing } = jest.mocked(player);
const hearing = (h: Hearing) => useHearing.mockReturnValue(h);
const mistake = (m: Partial<Mistake> = {}): Mistake => ({ id: "s:1", sessionId: "s", checkerId: "1", g: 2, state: "confirmed", errorClass: "wrong_word", timeMs: 0, ...m });
const sheet = (m: Mistake | null) => <MistakeSheet mistake={m} onClose={() => {}} onDispute={() => {}} />;

beforeEach(() => {
  jest.clearAllMocks();
  hearing({ status: "idle" });
  setSettings({ lang: "en", qari: 6, teacher: false, teacherQari: false });
});

test.each([["a mistake", {}], ["a pronunciation note", { errorClass: "ghunna" as const }]])("%s offers to hear its word, names the qari and where he comes from, and asks nothing until the tap", async (_, m) => {
  await render(sheet(mistake(m)));
  expect(screen.getByText("Mahmoud Khalil Al-Husary, from Quran.com")).toBeTruthy();
  expect(hearWord).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole("button", { name: "Hear a qari" }));
  expect(hearWord).toHaveBeenCalledWith(2);
});

test("the button stops the word while it plays, and closing the sheet does too", async () => {
  hearing({ status: "playing", g: 2, alone: true });
  const view = await render(sheet(mistake()));
  await fireEvent.press(screen.getByRole("button", { name: "Stop" }));
  expect(stopHearing).toHaveBeenCalledTimes(1);
  expect(hearWord).not.toHaveBeenCalled();
  await view.rerender(sheet(null));
  expect(stopHearing).toHaveBeenCalledTimes(2);
});

test("the sheet says when more than the word plays, and why nothing does", async () => {
  hearing({ status: "playing", g: 2, alone: false });
  const view = await render(sheet(mistake()));
  expect(screen.getByText(/more of the āyah plays/)).toBeTruthy();
  hearing({ status: "offline", g: 2 });
  await view.rerender(sheet(mistake()));
  expect(screen.getByText(/Check your internet/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Hear a qari" })).toBeTruthy();
  hearing({ status: "failed", g: 2 });
  await view.rerender(sheet(mistake()));
  expect(screen.getByText(/isn't available right now/)).toBeTruthy();
  // Another word's trouble isn't this one's.
  hearing({ status: "offline", g: 9 });
  await view.rerender(sheet(mistake()));
  expect(screen.queryByText(/Check your internet/)).toBeNull();
});

test("in Arabic the sheet names the qari in Arabic", async () => {
  setSettings({ lang: "ar" });
  await render(sheet(mistake()));
  expect(screen.getByRole("button", { name: "استمع إلى القارئ" })).toBeTruthy();
  expect(screen.getByText(/محمود خليل الحصري/)).toBeTruthy();
});

test("Settings keep the chosen qari, say what a recording sends, and offer him after an attempt in Teacher mode only", async () => {
  const view = await render(<QariSettings />);
  expect(screen.getByRole("radio", { name: "Mahmoud Khalil Al-Husary" })).toBeChecked();
  await fireEvent.press(screen.getByRole("radio", { name: "Mishary Rashid Al-Afasy" }));
  expect(getSettings().qari).toBe(7);
  expect(screen.getByRole("radio", { name: "Mishary Rashid Al-Afasy" })).toBeChecked();
  expect(screen.getByText(/never your voice/)).toBeTruthy();
  const after = () => screen.getByRole("switch", { name: "Qari after my attempt" });
  expect(after().props).toMatchObject({ disabled: true, value: false });
  setSettings({ teacher: true });
  await view.rerender(<QariSettings />);
  expect(after().props.disabled).toBe(false);
  await fireEvent(after(), "valueChange", true);
  expect(getSettings().teacherQari).toBe(true);
});
