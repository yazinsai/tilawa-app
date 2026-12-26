/**
 * Continuous mode: the Uthmani text reflowed in one vertical scroll at the reader's font size. Each Mushaf page
 * starts with its small page number, so a position here matches page mode.
 *
 * Pages differ in height and nothing can know them before layout, so the list holds a window of pages that starts at
 * the page in view and grows both ways as you scroll (prepending keeps the content still). A far jump starts a new
 * window, and so does any explicit jump, so landing on a page is always exact.
 */
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { quran } from "../quran/data";
import { arabicDigits } from "../quran";
import { useI18n } from "../ui/i18n";
import type { Palette } from "../ui/theme";
import { Basmala, SurahHeader, Tokens } from "./lines";
import type { Ink } from "./lines";
import { inView, offsetOf, setFollower, setRevealer } from "./follow";
import { useMissed } from "./missed";
import type { Frame, PagerHandle } from "./PageView";

const GROW = 4;
const VIEWABILITY = { itemVisiblePercentThreshold: 30 };

type Block = { kind: "surah"; surah: number } | { kind: "basmala" } | { kind: "flow"; tokens: number[] };

const blockCache = new Map<number, Block[]>();

/** A page's lines with consecutive text lines merged into one flow. */
function blocksOf(page: number): Block[] {
  const cached = blockCache.get(page);
  if (cached) return cached;
  const out: Block[] = [];
  for (const line of quran.layout.pages[page - 1].lines) {
    const last = out[out.length - 1];
    if (line.kind !== "text") out.push(line);
    else if (last?.kind === "flow") last.tokens.push(...line.tokens);
    else out.push({ kind: "flow", tokens: [...line.tokens] });
  }
  blockCache.set(page, out);
  return out;
}

const pagesIn = ([from, to]: [number, number]) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

type Props = { page: number; frame: Frame; size: number; c: Palette; onPage: (page: number) => void; onTap: () => void; onMistake: (g: number) => void };

export const ContinuousView = memo(
  forwardRef<PagerHandle, Props>(function ContinuousView({ page, frame, size, c, onPage, onTap, onMistake }, ref) {
    const list = useRef<FlatList<number>>(null);
    const scrollY = useRef(0);
    const [range, setRange] = useState<[number, number]>(() => [page, Math.min(quran.pageCount, page + GROW)]);
    const rangeRef = useRef(range);
    useEffect(() => {
      rangeRef.current = range;
    }, [range]);
    const startAt = (p: number) => {
      setRange([p, Math.min(quran.pageCount, p + GROW)]);
      onPage(p);
      list.current?.scrollToOffset({ offset: 0, animated: false });
    };
    useImperativeHandle(ref, () => ({
      // A jump starts a window at its page, loaded or not, so it always lands there.
      jump: startAt,
      // The current word keeps itself in view inside the window (setFollower below); a page outside it needs a window.
      follow(p) {
        const [from, to] = rangeRef.current;
        if (p < from || p > to) startAt(p);
      },
    }));
    // The current word reports where it is; keep it in the upper part of the screen.
    useEffect(() => {
      setFollower((word) =>
        word.measureInWindow((_x, y) => {
          if (!inView(y, frame)) list.current?.scrollToOffset({ offset: offsetOf(scrollY.current + y, frame), animated: true });
        }),
      );
      // A word the summary sent the reader to: measured within the list's content, so the scroll it lands on doesn't
      // depend on where the list was when the word got there. It lands at once, like the jump to its page: animated, it
      // stopped short of the word on Android, as the list loaded the pages before it.
      setRevealer((word) => {
        const content = list.current?.getScrollResponder()?.getInnerViewRef();
        if (!content) return;
        word.measureLayout(content, (_x, y) => list.current?.scrollToOffset({ offset: offsetOf(y, frame), animated: false }));
      });
      return () => {
        setFollower(null);
        setRevealer(null);
      };
    }, [frame]);
    const onPageRef = useRef(onPage);
    useEffect(() => {
      onPageRef.current = onPage;
    }, [onPage]);
    // Pages before the first load once it shows: added while the list is still mounting, they pushed the reader back.
    const [shown, setShown] = useState(false);
    const [viewable] = useState(() => ({ viewableItems }: { viewableItems: { item?: number }[] }) => {
      const first = viewableItems[0]?.item;
      if (!first) return;
      setShown(true);
      onPageRef.current(first);
    });
    const { t } = useI18n();
    const ink: Ink = useMemo(
      () => ({ size, lineHeight: size * 2.15, c, onMistake, hiddenMistake: t.hiddenMistake, noteHint: t.noteHint, missedHint: t.missedHint }),
      [size, c, onMistake, t.hiddenMistake, t.noteHint, t.missedHint],
    );
    const data = useMemo(() => pagesIn(range), [range]);
    const renderItem = useCallback(({ item }: { item: number }) => <ContinuousPage page={item} ink={ink} onTap={onTap} />, [ink, onTap]);
    const onEndReached = useCallback(() => setRange(([from, to]) => [from, Math.min(quran.pageCount, to + GROW)]), []);
    const onStartReached = useCallback(() => setRange(([from, to]) => [Math.max(1, from - GROW), to]), []);
    const contentContainerStyle = useMemo(() => ({ paddingTop: frame.top + 8, paddingBottom: frame.bottom + 40 }), [frame.top, frame.bottom]);
    return (
      <FlatList
        ref={list}
        data={data}
        keyExtractor={String}
        renderItem={renderItem}
        onEndReached={onEndReached}
        onStartReached={shown ? onStartReached : undefined}
        onEndReachedThreshold={1.5}
        onStartReachedThreshold={0.5}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onViewableItemsChanged={viewable}
        viewabilityConfig={VIEWABILITY}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        contentContainerStyle={contentContainerStyle}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={5}
        extraData={ink}
      />
    );
  }),
  // `page` only seeds the initial window on mount; later navigation uses the imperative handle.
  (a, b) => a.frame === b.frame && a.size === b.size && a.c === b.c && a.onPage === b.onPage && a.onTap === b.onTap && a.onMistake === b.onMistake,
);

const ContinuousPage = memo(function ContinuousPage({ page, ink, onTap }: { page: number; ink: Ink; onTap: () => void }) {
  const { c, size } = ink;
  const missed = useMissed(page);
  return (
    <Pressable onPress={onTap} style={styles.page} accessible={false}>
      <View style={styles.mark}>
        <View style={[styles.hair, { backgroundColor: c.rule }]} />
        <Text style={[styles.folio, { color: c.muted }]}>{arabicDigits(page)}</Text>
        <View style={[styles.hair, { backgroundColor: c.rule }]} />
      </View>
      {blocksOf(page).map((b, i) =>
        b.kind === "surah" ? (
          <SurahHeader key={i} surah={b.surah} size={size} height={size * 2.6} c={c} />
        ) : b.kind === "basmala" ? (
          <Basmala key={i} size={size} height={size * 2.3} c={c} />
        ) : (
          <View key={i} style={[styles.flow, { columnGap: size * 0.12 }]}>
            <Tokens tokens={b.tokens} ink={ink} missed={missed} />
          </View>
        ),
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  page: { paddingHorizontal: 18 },
  mark: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 10, paddingHorizontal: 40 },
  hair: { flex: 1, height: StyleSheet.hairlineWidth },
  folio: { fontSize: 12, fontVariant: ["tabular-nums"] },
  flow: { flexDirection: "row", flexWrap: "wrap", direction: "rtl", justifyContent: "flex-start" },
});
