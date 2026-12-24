import { act, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Platform, Text } from "react-native";
import { Sheet } from "../Sheet";

/** The native side of the modals, as iOS runs it: one at a time, and one asked for while another is up never shows. */
const mockNative = { up: [] as object[], refused: 0, dismissals: [] as (() => void)[] };

jest.mock("react-native/Libraries/Modal/Modal", () => {
  const { useEffect, useRef } = jest.requireActual<typeof import("react")>("react");
  return {
    __esModule: true,
    default: function MockModal({ visible, onDismiss, children }: { visible: boolean; onDismiss?: () => void; children: ReactNode }) {
      const dismissed = useRef(onDismiss);
      useEffect(() => {
        dismissed.current = onDismiss;
      });
      useEffect(() => {
        if (!visible) return;
        const me = {};
        if (mockNative.up.length) mockNative.refused++;
        mockNative.up.push(me);
        // The dismissal lands later, and is reported on iOS only.
        return () => {
          mockNative.dismissals.push(() => {
            mockNative.up = mockNative.up.filter((m) => m !== me);
            if (jest.requireActual<typeof import("react-native")>("react-native").Platform.OS === "ios") dismissed.current?.();
          });
        };
      }, [visible]);
      return visible ? children : null;
    },
  };
});

const land = () => act(async () => mockNative.dismissals.splice(0).forEach((d) => d()));

const os = Platform.OS;
beforeEach(() => Object.assign(mockNative, { up: [], refused: 0, dismissals: [] }));
afterEach(() => {
  Platform.OS = os;
});

/** What the reader does: one state picks the sheet, so one closes in the same render as the next opens. */
function Reader({ sheet }: { sheet: "mistake" | "summary" | "report" | "ask" | null }) {
  return (["mistake", "summary", "report", "ask"] as const).map((s) => (
    <Sheet key={s} visible={sheet === s} onClose={() => {}}>
      <Text>{s}</Text>
    </Sheet>
  ));
}

test.each([
  ["mistake", "report"],
  ["summary", "report"],
  ["summary", "ask"],
  // The report is declared after the mistake: the order must not matter.
  ["report", "mistake"],
] as const)("on iOS, the %s sheet's modal is gone before the %s sheet's is asked for", async (from, to) => {
  await render(<Reader sheet={from} />);
  expect(screen.getByText(from)).toBeTruthy();
  await screen.rerender(<Reader sheet={to} />);
  expect(screen.queryByText(to)).toBeNull();
  await land();
  expect(screen.getByText(to)).toBeTruthy();
  expect(screen.queryByText(from)).toBeNull();
  expect(mockNative.up).toHaveLength(1);
  expect(mockNative.refused).toBe(0);
});

test("a sheet closed while it waited never opens, and the next one still does", async () => {
  await render(<Reader sheet="mistake" />);
  await screen.rerender(<Reader sheet="report" />);
  await screen.rerender(<Reader sheet={null} />);
  await land();
  expect(mockNative.up).toHaveLength(0);
  await screen.rerender(<Reader sheet="summary" />);
  expect(screen.getByText("summary")).toBeTruthy();
});

test("a sheet reopened while its modal is still going comes back", async () => {
  await render(<Reader sheet="mistake" />);
  await screen.rerender(<Reader sheet={null} />);
  await screen.rerender(<Reader sheet="mistake" />);
  await land();
  expect(screen.getByText("mistake")).toBeTruthy();
  expect(mockNative.refused).toBe(0);
});

test("a sheet that goes with its screen leaves the way clear", async () => {
  await render(<Reader sheet="mistake" />);
  await screen.unmount();
  await land();
  await render(<Reader sheet="summary" />);
  expect(screen.getByText("summary")).toBeTruthy();
});

test("Android reports no dismissal: the next sheet opens once the last one's modal is unmounted", async () => {
  Platform.OS = "android";
  await render(<Reader sheet="summary" />);
  await screen.rerender(<Reader sheet="report" />);
  expect(screen.getByText("report")).toBeTruthy();
  expect(screen.queryByText("summary")).toBeNull();
});
