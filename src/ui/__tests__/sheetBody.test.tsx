import { act, renderHook } from "@testing-library/react-native";
import type { LayoutChangeEvent } from "react-native";
import { useSheetScroll } from "../SheetBody";

/** The body sits 72 pt down the sheet, under the grip and title, and is `height` pt tall. */
const laidOut = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 72, width: 390, height } } }) as LayoutChangeEvent;

test("content that fits does not scroll, and a drag anywhere moves the sheet", async () => {
  const { result } = await renderHook(() => useSheetScroll());
  await act(async () => {
    result.current.body.onLayout(laidOut(300));
    result.current.body.onContentSizeChange(390, 300);
  });
  expect(result.current.body.scrollEnabled).toBe(false);
  expect(result.current.hitSlop).toEqual({ top: 0, bottom: 0 });
});

test("content taller than its room scrolls, and the sheet is dragged by its grip and title", async () => {
  const { result } = await renderHook(() => useSheetScroll());
  await act(async () => {
    result.current.body.onLayout(laidOut(600));
    result.current.body.onContentSizeChange(390, 900);
  });
  expect(result.current.body.scrollEnabled).toBe(true);
  expect(result.current.hitSlop).toEqual({ top: 0, height: 72 });
});
