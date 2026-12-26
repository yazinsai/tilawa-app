import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import Settings from "../../../app/settings";
import Pronunciation from "../../../app/pronunciation";
import { DisplaySheet } from "../../reader/sheets";
import { getSettings, setSettings } from "../settings";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../../reports", () => ({ reportsAvailable: true, useSentReports: () => [] }));

test.each([
  ["en", "More options", "Vibrate on mistakes", "Strict"],
  ["ar", "خيارات إضافية", "اهتزاز عند الخطأ", "دقيق"],
  ["fr", "Plus d'options", "Vibrer à chaque faute", "Strict"],
] as const)("settings keeps secondary switches collapsed in %s", async (lang, more, vibrate, strict) => {
  setSettings({ lang, checkingLevel: "normal" });
  await render(<Settings />);
  expect(screen.queryByText(vibrate)).toBeNull();
  await fireEvent.press(screen.getByText(strict));
  expect(getSettings().checkingLevel).toBe("strict");
  await fireEvent.press(screen.getByText(more));
  expect(screen.getByText(vibrate)).toBeTruthy();
  await fireEvent.press(screen.getByText(more));
  expect(screen.queryByText(vibrate)).toBeNull();
});

test("the reader shows custom rules, switches to Easy and opens customization", async () => {
  setSettings({ lang: "en", checkingLevel: "strict", pronunciationGroups: ["madd"] });
  const close = jest.fn();
  await render(<DisplaySheet visible onClose={close} clips={[]} onFeedClip={jest.fn()} />);
  expect(screen.getByText(/Custom rules · Madd/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Easy"));
  expect(screen.getByText(/2 seconds/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Customize rules"));
  expect(close).toHaveBeenCalled();
  expect(router.push).toHaveBeenCalledWith("/pronunciation");
  await render(<Pronunciation />);
  expect(screen.getByText("Checking level · Easy")).toBeTruthy();
  await fireEvent(screen.getByLabelText("Check pronunciation"), "valueChange", true);
  await fireEvent(screen.getByLabelText("Ghunna"), "valueChange", true);
  expect(getSettings()).toMatchObject({
    checkingLevel: "easy", pronunciation: true, pronunciationGroups: ["letters", "vowels", "madd", "ghunna"],
  });
});
