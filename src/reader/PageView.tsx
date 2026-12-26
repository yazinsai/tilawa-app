/**
 * Page mode: the 604 Madani pages, each filling the screen width with its exact printed lines. On a screen wider than
 * it is tall (an iPad on its side) the text keeps that width and the page scrolls. Pages run right to left (page 1
 * on the right), pinch to zoom, and the list follows the reciter to the page of the current word.
 */
import { forwardRef, memo, Profiler, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { FlatList, I18nManager, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { quran } from "../quran/data";
import { arabicDigits } from "../quran";
import type { Palette } from "../ui/theme";
import { useReducedMotion } from "../ui/motion";
import { Curl, Leaf, Spine } from "./PageTurn";
import { Basmala, JustifiedLine, SurahHeader } from "./lines";
import type { Ink } from "./lines";
import { inView, offsetOf, setFollower, setRevealer } from "./follow";
import { useMissed } from "./missed";
import { useI18n } from "../ui/i18n";

/** A printed line is 17 font sizes wide: three in four fit at their natural width. At 16, half were squeezed, by up to a quarter. */
const SIZE_PER_WIDTH = 1 / 17;
/** Font size as a share of the row height. */
const SIZE_PER_ROW = 0.56;
const ROWS = 15;
const PAGES = Array.from({ length: quran.pageCount }, (_, i) => i + 1);

export type Frame = { width: number; height: number; top: number; bottom: number };
/**
 * `jump` is an explicit move (navigation, a heatmap cell): it always lands on the page. `follow` keeps the reciter's
 * current word in view and may leave the view where it is when the word already shows.
 */
export type PagerHandle = { jump(page: number): void; follow(page: number): void };

type Props = {
  page: number;
  frame: Frame;
  /** How much of the page's bottom something covers (the open debug panel): the page keeps its size and scrolls. */
  cover?: number;
  c: Palette;
  onPage: (page: number) => void;
  onTap: () => void;
  onMistake: (g: number) => void;
};

/**
 * `inverted` mirrors a horizontal list with scaleX: -1, which React Native on Android sets as a 180° turn about the X
 * axis. That gives the text a perspective matrix, and Android 13 never drops such text from its glyph cache: every
 * frame adds more, until drawing takes seconds and the app stops responding. A half turn in the plane, undone in each
 * cell, looks the same and stays flat. React Native does this for vertical lists itself.
 */
const HALF_TURN = Platform.OS === "android" && !I18nManager.isRTL ? { transform: [{ scale: -1 }] } : undefined;

const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

export const PageView = memo(
  forwardRef<PagerHandle, Props>(function PageView({ page, frame, cover = 0, c, onPage, onTap, onMistake }, ref) {
  const list = useRef<FlatList<number>>(null);
  // The zoomed page. It holds the pager still, but only while it is the page in view: a jump or a turn that follows the
  // reciter takes the reader off it, and that ends the zoom, or the page they land on couldn't be swiped.
  const [zoomed, setZoomed] = useState<number | null>(null);
  const inViewRef = useRef<number | undefined>(page);
  const onZoom = useCallback((item: number, on: boolean) => {
    // A pinch that ends once its page has gone doesn't count.
    const holds = on && item === inViewRef.current;
    setZoomed((was) => (holds ? item : was === item ? null : was));
    return holds;
  }, []);
  useImperativeHandle(ref, () => ({
    jump: (p) => list.current?.scrollToIndex({ index: p - 1, animated: false }),
    follow: (p) => list.current?.scrollToIndex({ index: p - 1, animated: true }),
  }));
  // FlatList wants one onViewableItemsChanged for its lifetime; it reads the latest onPage through a ref.
  const onPageRef = useRef(onPage);
  useEffect(() => {
    onPageRef.current = onPage;
  }, [onPage]);
  const [viewable] = useState(() => ({ viewableItems }: { viewableItems: { item?: number }[] }) => {
    const first = viewableItems[0]?.item;
    // None for a moment after a jump, until its page is there.
    inViewRef.current = first;
    setZoomed((was) => (was === first ? was : null));
    if (first) onPageRef.current(first);
  });
  // Where the list is, in pages (0 is page 1), read off the scroll on the UI thread for the page turn. Under native
  // RTL the offset counts from the left, as VirtualizedList itself reads it.
  const p = useSharedValue(page - 1);
  const rtl = I18nManager.isRTL;
  const onScroll = useAnimatedScrollHandler((e) => {
    const x = rtl ? e.contentSize.width - e.layoutMeasurement.width - e.contentOffset.x : e.contentOffset.x;
    p.set(x / e.layoutMeasurement.width);
  });
  // A scrolling page keeps the current word in view, and lands on a word the summary sent the reader to.
  const scrolls = cover > 0 || isWide(frame);
  const scrollers = useRef(new Map<number, ComponentRef<typeof ScrollView>>());
  useEffect(() => {
    if (!scrolls) return;
    const scrollTo = (word: ComponentRef<typeof View>, g: number, animated: boolean) => {
      const scroller = scrollers.current.get(quran.pageOfG(g));
      const content = scroller?.getInnerViewRef();
      if (content) word.measureLayout(content, (_x, y) => scroller?.scrollTo({ y: offsetOf(y, frame), animated }));
    };
    setFollower((word, g) => word.measureInWindow((_x, y) => !inView(y, frame) && scrollTo(word, g, true)));
    setRevealer((word, g) => scrollTo(word, g, false));
    return () => {
      setFollower(null);
      setRevealer(null);
    };
  }, [scrolls, frame]);
  // Reduce Motion: the plain slide.
  const still = useReducedMotion();
  const render = useCallback(
    ({ item }: { item: number }) => (
      <Leaf index={item - 1} p={p} count={PAGES.length} width={frame.width} height={frame.height} still={still}>
        <Zoomable width={frame.width} height={frame.height} onTap={onTap} zoomed={zoomed === item} onZoom={(on) => onZoom(item, on)}>
          {scrolls ? (
            <ScrollView
              ref={(view) => {
                if (view) scrollers.current.set(item, view);
                return () => void scrollers.current.delete(item);
              }}
              scrollEnabled={zoomed === null}
              style={{ height: frame.height }}
              contentContainerStyle={{ paddingBottom: cover }}
              showsVerticalScrollIndicator={false}
            >
              <MushafPage page={item} frame={frame} c={c} onMistake={onMistake} />
            </ScrollView>
          ) : __DEV__ ? (
            <Profiler id={`page ${item}`} onRender={logPageRender}>
              <MushafPage page={item} frame={frame} c={c} onMistake={onMistake} />
            </Profiler>
          ) : (
            <MushafPage page={item} frame={frame} c={c} onMistake={onMistake} />
          )}
        </Zoomable>
      </Leaf>
    ),
    [frame, cover, scrolls, zoomed, onZoom, c, onTap, onMistake, p, still],
  );
  return (
    <View style={{ width: frame.width, height: frame.height, overflow: "hidden" }}>
      <Animated.FlatList
        ref={list}
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={PAGES}
        keyExtractor={String}
        renderItem={render}
        horizontal
        // Pages run right to left in either UI language. Under native RTL the list already starts at the right; in a
        // left-to-right app, inverting it does the same. VirtualizedList takes its offsets from I18nManager.isRTL, so
        // the list must keep the app's own direction rather than override it.
        inverted={!I18nManager.isRTL}
        style={HALF_TURN}
        CellRendererComponentStyle={HALF_TURN}
        pagingEnabled
        scrollEnabled={zoomed === null}
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={page - 1}
        getItemLayout={(_, index) => ({ length: frame.width, offset: frame.width * index, index })}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={1}
        onViewableItemsChanged={viewable}
        viewabilityConfig={VIEWABILITY}
      />
      <Spine c={c} top={frame.top} bottom={frame.bottom} />
      {!still && <Curl p={p} count={PAGES.length} width={frame.width} top={frame.top} bottom={frame.bottom} c={c} />}
    </View>
  );
  }),
  // `page` only seeds initialScrollIndex on mount; later navigation uses the imperative handle.
  (a, b) => a.frame === b.frame && a.cover === b.cover && a.c === b.c && a.onPage === b.onPage && a.onTap === b.onTap && a.onMistake === b.onMistake,
);

/** Dev only: how long a page takes to render (React's own measure), to spot slow pages while swiping. */
const logPageRender = (id: string, phase: string, ms: number) => phase === "mount" && console.log(`[perf] ${id} mount ${ms.toFixed(1)} ms`);

const isWide = (frame: Frame) => frame.width > frame.height;

/**
 * A page's text size, row height and full height. Upright, the whole page fits the screen. On a wide screen that would
 * set small words far apart, so the text fills the width and the page grows taller than the screen.
 */
export function pageMetrics(frame: Frame, lines: number) {
  const padX = frame.width * 0.04;
  const width = frame.width - 2 * padX;
  const footer = 24;
  const around = frame.top + frame.bottom + footer + 8;
  const widest = width * SIZE_PER_WIDTH;
  const wide = isWide(frame);
  const rowH = wide ? widest / SIZE_PER_ROW : (frame.height - around) / ROWS;
  return { padX, width, footer, rowH, size: Math.min(widest, rowH * SIZE_PER_ROW), height: wide ? Math.max(frame.height, lines * rowH + around) : frame.height };
}

/** One printed page: 15 rows (8 on pages 1 and 2, centered), lines justified edge to edge. */
export const MushafPage = memo(function MushafPage({ page, frame, c, onMistake }: { page: number; frame: Frame; c: Palette; onMistake: (g: number) => void }) {
  const lines = quran.layout.pages[page - 1].lines;
  const { padX, width, footer, rowH, size, height } = pageMetrics(frame, lines.length);
  const { t } = useI18n();
  const ink: Ink = useMemo(() => ({ size, lineHeight: rowH, c, onMistake, hiddenMistake: t.hiddenMistake, noteHint: t.noteHint, missedHint: t.missedHint }), [size, rowH, c, onMistake, t.hiddenMistake, t.noteHint, t.missedHint]);
  const missed = useMissed(page);
  return (
    <View style={{ width: frame.width, height, backgroundColor: c.paper, paddingTop: frame.top + 4, paddingBottom: frame.bottom, paddingHorizontal: padX }}>
      <View style={[styles.body, lines.length < ROWS && styles.short]}>
        {lines.map((line, i) =>
          line.kind === "surah" ? (
            <SurahHeader key={i} surah={line.surah} size={size} height={rowH} c={c} />
          ) : line.kind === "basmala" ? (
            <Basmala key={i} size={size} height={rowH} c={c} />
          ) : (
            <JustifiedLine key={i} tokens={line.tokens} ink={ink} missed={missed} width={width} height={rowH} centered={line.centered} />
          ),
        )}
      </View>
      <Text style={[styles.folio, { color: c.muted, height: footer, lineHeight: footer }]}>{arabicDigits(page)}</Text>
    </View>
  );
});

/**
 * Pinch to zoom (1-3x), pan while zoomed, double tap to reset, single tap for the chrome. The pager owns `zoomed`: it
 * ends the zoom of a page that leaves the view, and `onZoom` says whether a zoom holds.
 */
function Zoomable({
  width,
  height,
  onTap,
  zoomed,
  onZoom,
  children,
}: {
  width: number;
  height: number;
  onTap: () => void;
  zoomed: boolean;
  onZoom: (on: boolean) => boolean;
  children: React.ReactNode;
}) {
  const scale = useSharedValue(1);
  const base = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const clampX = (v: number, s: number) => {
    "worklet";
    const m = (width * (s - 1)) / 2;
    return Math.min(m, Math.max(-m, v));
  };
  const clampY = (v: number, s: number) => {
    "worklet";
    const m = (height * (s - 1)) / 2;
    return Math.min(m, Math.max(-m, v));
  };
  const settle = () => {
    "worklet";
    scale.set(withTiming(1, { duration: 160 }));
    base.set(1);
    x.set(withTiming(0, { duration: 160 }));
    y.set(withTiming(0, { duration: 160 }));
  };
  const report = (on: boolean) => {
    if (!onZoom(on) && on) settle();
  };
  const reset = () => {
    "worklet";
    settle();
    scheduleOnRN(report, false);
  };
  // The pager ended the zoom, so the page is its own size when the reader comes back to it. After a double tap it
  // already is (`base`).
  useEffect(() => {
    if (!zoomed) return;
    return () => {
      if (base.get() !== 1) settle();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the zoom ends
  }, [zoomed]);
  const pinch = usePinchGesture({
    onUpdate: (e) => {
      scale.set(Math.min(3, Math.max(1, base.get() * e.scale)));
      x.set(clampX(x.get(), scale.get()));
      y.set(clampY(y.get(), scale.get()));
    },
    onDeactivate: () => {
      if (scale.get() < 1.05) return reset();
      base.set(scale.get());
      scheduleOnRN(report, true);
    },
  });
  const pan = usePanGesture({
    enabled: zoomed,
    onActivate: () => {
      startX.set(x.get());
      startY.set(y.get());
    },
    onUpdate: (e) => {
      x.set(clampX(startX.get() + e.translationX, scale.get()));
      y.set(clampY(startY.get() + e.translationY, scale.get()));
    },
  });
  // Only listen for double-tap while zoomed: otherwise every single tap waits for RNGH's double-tap timeout before toggling chrome.
  const double = useTapGesture({ numberOfTaps: 2, enabled: zoomed, maxDelay: 250, maxDistance: 10, onDeactivate: (e) => !e.canceled && reset() });
  // A tap that moves is a swipe. Without a limit a quick flick counted as a tap, and the tap taking the touch left the
  // pager without the finger-up it snaps on, stopped between pages.
  const single = useTapGesture({ runOnJS: true, maxDistance: 10, onDeactivate: (e) => !e.canceled && onTap() });
  const gesture = useSimultaneousGestures(pinch, pan, useExclusiveGestures(double, single));
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[{ width, height, overflow: "hidden" }, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  short: { justifyContent: "center" },
  folio: { textAlign: "center", fontSize: 13, fontVariant: ["tabular-nums"] },
});
