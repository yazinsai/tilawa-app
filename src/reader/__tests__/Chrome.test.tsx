import { render, screen } from "@testing-library/react-native";
import type { ReciteStatus } from "../../recite/state";
import { setSettings } from "../../ui/settings";
import { palettes } from "../../ui/theme";
import { BottomBar } from "../Chrome";

jest.mock("react-native-svg", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  return { __esModule: true, default: View, Circle: View, Defs: View, Path: View, RadialGradient: View, Rect: View, Stop: View };
});

const nop = () => {};
const bar = (status: ReciteStatus) => (
  <BottomBar bottom={0} c={palettes.light} status={status} hide={false} showSides onMic={nop} onStop={nop} onHide={nop} onHint={nop} onDisplay={nop} />
);

beforeEach(() => setSettings({ lang: "en" }));

// A native touch stays with the view it began on. If that is an icon the next status unmounts, the button never hears
// the finger lift.
test.each([
  ["idle", "Start reciting"],
  ["loading", "Stop reciting"],
  ["listening", "Stop reciting"],
  ["paused", "Carry on reciting"],
  ["stopping", "Stop reciting"],
] as const)("while %s, a touch on the mic lands on the button, not on an icon a status change unmounts", async (status, name) => {
  await render(bar(status));
  const mic = screen.getByRole("button", { name });
  expect(mic.children.length).toBeGreaterThan(0);
  for (const child of mic.children) expect(child).toHaveProp("pointerEvents", "none");
});
