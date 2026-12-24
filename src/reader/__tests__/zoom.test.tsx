import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { arabicDigits } from "../../quran";
import { palettes } from "../../ui/theme";
import { PageView } from "../PageView";

jest.mock("react-native-svg", () => ({ __esModule: true, default: () => null, Circle: () => null, Path: () => null }));

type Pinch = { onUpdate: (e: { scale: number }) => void; onDeactivate: () => void };
/** The pinch of the page rendered last. */
const mockPinch: { last?: Pinch } = {};
jest.mock("react-native-gesture-handler", () => {
  const gesture = () => ({});
  return {
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    usePanGesture: gesture,
    useTapGesture: gesture,
    useSimultaneousGestures: gesture,
    useExclusiveGestures: gesture,
    usePinchGesture: (pinch: Pinch) => {
      mockPinch.last = pinch;
      return {};
    },
  };
});

const WIDTH = 400;
const HEIGHT = 800;
const frame = { width: WIDTH, height: HEIGHT, top: 40, bottom: 20 };
const nop = () => {};

const pager = () => screen.container.queryAll((n) => n.type === "RCTScrollView")[0]!;
const swipes = () => pager().props.scrollEnabled;
const shown = (page: number) => screen.queryByText(arabicDigits(page)) !== null;
/** The pager comes to rest on `page`, as after a jump or a turn that follows the reciter. */
const land = (page: number) =>
  fireEvent.scroll(pager(), {
    nativeEvent: { contentOffset: { x: (page - 1) * WIDTH, y: 0 }, contentSize: { width: 604 * WIDTH, height: HEIGHT }, layoutMeasurement: { width: WIDTH, height: HEIGHT } },
  });
const zoom = (pinch: Pinch) =>
  act(async () => {
    pinch.onUpdate({ scale: 2 });
    pinch.onDeactivate();
  });

/** The pager open on page 10 alone, and that page's pinch. */
async function open() {
  await render(<PageView page={10} frame={frame} c={palettes.light} onPage={nop} onTap={nop} onMistake={nop} />);
  const pinch = mockPinch.last!;
  await fireEvent(pager(), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: HEIGHT } } });
  await fireEvent(pager(), "contentSizeChange", 604 * WIDTH, HEIGHT);
  await land(10);
  return pinch;
}

test("a zoomed page holds the pager still", async () => {
  const pinch = await open();
  expect(swipes()).toBe(true);
  await zoom(pinch);
  expect(swipes()).toBe(false);
  await land(10);
  expect(swipes()).toBe(false);
});

test("a jump far from a zoomed page, which unmounts it, lets the pages be swiped again", async () => {
  await zoom(await open());
  await land(300);
  await waitFor(() => expect(shown(300)).toBe(true));
  await waitFor(() => expect(shown(10)).toBe(false));
  expect(swipes()).toBe(true);
});

test("a turn to the page after a zoomed one, which stays mounted, lets the pages be swiped again, there and back", async () => {
  await zoom(await open());
  await land(11);
  await waitFor(() => expect(shown(11)).toBe(true));
  expect(shown(10)).toBe(true);
  expect(swipes()).toBe(true);
  await land(10);
  expect(swipes()).toBe(true);
});

test("a pinch that ends after its page has turned away doesn't hold the pager", async () => {
  const pinch = await open();
  await land(11);
  await zoom(pinch);
  expect(swipes()).toBe(true);
});
