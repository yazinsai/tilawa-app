import { useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import type { LayoutChangeEvent, ScrollViewProps } from "react-native";

/**
 * For a sheet whose content can be taller than the screen, as with large text: `body` goes on its `SheetBody`, and
 * `hitSlop` on its drag. While the content scrolls, a drag on it is the scroll's, so the sheet is dragged by the grip
 * and title only.
 */
export function useSheetScroll() {
  // Where the body sits in the sheet, and how tall what it holds is.
  const [box, setBox] = useState({ y: 0, height: 0 });
  const [content, setContent] = useState(0);
  const scrolls = box.height > 0 && content > box.height + 1;
  return {
    hitSlop: scrolls ? { top: 0, height: box.y } : { top: 0, bottom: 0 },
    body: {
      scrollEnabled: scrolls,
      onLayout: (e: LayoutChangeEvent) => setBox({ y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height }),
      onContentSizeChange: (_width: number, height: number) => setContent(height),
    },
  };
}

/** A sheet's content, under its title. It takes its own height until the sheet runs out of screen, then scrolls. */
export function SheetBody({ children, ...scroll }: ScrollViewProps & { children: ReactNode }) {
  return (
    <ScrollView {...scroll} style={styles.body} contentContainerStyle={styles.content} alwaysBounceVertical={false}>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Out to the sheet's edges, so the scroll bar runs clear of the text and nothing is clipped at the sides.
  body: { flexGrow: 0, marginHorizontal: -22 },
  content: { paddingHorizontal: 22, gap: 16 },
});
