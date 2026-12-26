import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { quran } from "../../quran/data";
import { reciteStore } from "../../recite/store";
import { setSettings } from "../../ui/settings";
import { saveRecall } from "../recall";
import { Repeats } from "../Repeats";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() } }));

beforeEach(() => setSettings({ lang: "en" }));

test("lists what keeps going wrong with its place and count, and leads back to it with the words in view", async () => {
  await render(<Repeats />);
  expect(screen.getByText(/^None so far/)).toBeTruthy();
  const { g0, words } = quran.ayahAt(2, 3)!;
  const missed = [{ from: g0, to: g0 + words.length - 1, error: "skipped_passage" as const }];
  await act(async () => {
    saveRecall(1, { right: [], missed });
    saveRecall(2, { right: [], missed });
  });
  expect(screen.getByText("Missed 2 of 2 times")).toBeTruthy();
  reciteStore.dispatch({ type: "hide", on: true });
  await fireEvent.press(screen.getByText("Al-Baqara 3"));
  expect(router.dismissTo).toHaveBeenCalledWith({ pathname: "/", params: expect.objectContaining({ page: "2" }) });
  expect(reciteStore.get()).toMatchObject({ hide: false, reveal: g0 });
});

test("a long list shows its strongest few until asked for the rest", async () => {
  const missed = Array.from({ length: 7 }, (_, i) => ({ from: 9000 + 2 * i, to: 9000 + 2 * i, error: "wrong_word" as const }));
  saveRecall(3, { right: [], missed });
  saveRecall(4, { right: [], missed });
  await render(<Repeats />);
  expect(screen.getAllByText("Missed 2 of 2 times")).toHaveLength(5);
  await fireEvent.press(screen.getByText("Show all 8"));
  expect(screen.getAllByText("Missed 2 of 2 times")).toHaveLength(8);
});
