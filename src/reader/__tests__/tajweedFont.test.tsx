import { act, renderHook } from "@testing-library/react-native";
import { isLoaded, loadAsync } from "expo-font";
import { setSettings } from "../../ui/settings";
import { fonts } from "../../ui/theme";
import { useTajweed } from "../tajweed";

// As on Android, where the coloured letters come from a font of their own.
jest.mock("../tajweedFont", () => ({ TAJWEED_FONTS: { light: 1, dark: 2 } }));
jest.mock("expo-font", () => ({ isLoaded: jest.fn(() => false), loadAsync: jest.fn() }));

test("on Android words stay plain until the theme's font has loaded, and it loads only once colours are on", async () => {
  let arrive = () => {};
  jest.mocked(loadAsync).mockImplementation(() => new Promise<void>((done) => (arrive = done)));
  setSettings({ theme: "light", tajweed: false });
  const { result } = await renderHook(() => useTajweed());
  expect(result.current).toBeUndefined();
  expect(loadAsync).not.toHaveBeenCalled();

  await act(async () => setSettings({ tajweed: true }));
  expect(loadAsync).toHaveBeenCalledWith({ [fonts.tajweed.light]: 1 });
  expect(result.current).toBeUndefined();
  await act(async () => arrive());
  expect(result.current).toBe("light");

  await act(async () => setSettings({ theme: "dark" })); // the other theme's font, on its own
  expect(loadAsync).toHaveBeenLastCalledWith({ [fonts.tajweed.dark]: 2 });
  expect(result.current).toBeUndefined();
  await act(async () => arrive());
  expect(result.current).toBe("dark");

  await act(async () => setSettings({ tajweed: false }));
  expect(result.current).toBeUndefined();
  expect(isLoaded).toHaveBeenCalled();
});
