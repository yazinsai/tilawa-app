/**
 * The welcome, shown once over the reader: three pages while the sky goes from night to dawn. The first two show the
 * app at work on Al-Fātiḥah (following a recitation, then hide mode); the third says what Tilawa never does. A fourth,
 * in full day, asks to share flagged moments (on unless turned off), when this build can send reports; Skip leads
 * there rather than past it. Leaving it fades the sky away onto the Mushaf underneath. Everything that moves follows
 * the finger: the sky, the button and the dots are all read off how far the pages have been dragged.
 */
import { StatusBar } from "expo-status-bar";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, I18nManager, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";
import type { FlatList, StyleProp, ViewStyle } from "react-native";
import Animated, { FadeIn, FadeOut, interpolate, interpolateColor, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useI18n } from "../ui/i18n";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { motion } from "../ui/motion";
import { Press } from "../ui/Press";
import { reportsAvailable } from "../reports";
import { getSettings, setSettings, useSetting } from "../ui/settings";
import { SUN } from "../ui/Sky";
import { fonts, type as typeScale, useColors } from "../ui/theme";
import { MushafDemo } from "./MushafDemo";
import { Lanterns, Scene, useLanternMotion } from "./Scene";

const PAGES = reportsAvailable ? [0, 1, 2, 3] : [0, 1, 2];
/** The page where the sky reaches full day; the share page stays there. */
const DAWN = 2;
/** How far the ground's edge curves up at its middle. */
const ARC = 26;
/** What the button and the dots take at the foot of a page, above the bottom inset. */
const CONTROLS = 124;
/** The ground at night, and the text that sits on it. */
const NIGHT = { ground: "#05060B", ink: "#F3ECDD", muted: "rgba(243,236,221,0.74)" };

const VIEWABILITY = { itemVisiblePercentThreshold: 55 };

export function Welcome() {
  const { c } = useColors();
  const { t, rtl, num } = useI18n();
  const ts = typeScale(rtl);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const list = useRef<FlatList<number>>(null);
  const [index, setIndex] = useState(0);
  const last = index === PAGES.length - 1;
  const horizon = Math.round(height * (height < 740 ? 0.44 : 0.55));
  // The band of the city left clear under the demo card, where there is room for it.
  const city = height < 740 ? 0 : 50;

  // Each page's ground starts at the horizon, and higher when its words need the room, as with large text or on the
  // share page of a small phone. It goes no higher than a third of the screen: past that, the words scroll.
  const [needs, setNeeds] = useState<number[]>([]);
  const measure = useCallback((page: number, need: number) => {
    setNeeds((all) => (all[page] === need ? all : PAGES.map((i) => (i === page ? need : all[i]))));
  }, []);
  const edges = PAGES.map((i) => Math.max(Math.round(height / 3), Math.min(horizon, height - insets.bottom - CONTROLS - (needs[i] ?? 0))));

  // How far through the pages the finger is: 0 night, 1 first light, 2 dawn.
  const sky = useSharedValue(0);
  // A right-to-left list counts its offset from the far end on some platforms. The first movement starts on page 0,
  // so where it reports from tells which.
  const fromEnd = useSharedValue(-1);
  const onScroll = useAnimatedScrollHandler((e) => {
    const pages = Math.abs(e.contentOffset.x) / width;
    if (fromEnd.get() < 0) fromEnd.set(pages > 1 ? 1 : 0);
    sky.set(fromEnd.get() ? PAGES.length - 1 - pages : pages);
  });

  // The scene is drawn for night to dawn; past dawn it holds still.
  const day = useDerivedValue(() => Math.min(sky.get(), DAWN));

  const go = (i: number) => list.current?.scrollToIndex({ index: i, animated: !motion.reduced });
  // Sharing is on unless turned off on its page.
  const done = () => setSettings({ onboarded: true, ...(reportsAvailable && getSettings().share === "unasked" ? { share: "yes" as const } : {}) });
  const skipTo = () => (reportsAvailable ? go(PAGES.length - 1) : done());

  // Android's back button steps back through the pages before it leaves the app.
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (indexRef.current === 0) return false;
      list.current?.scrollToIndex({ index: indexRef.current - 1, animated: true });
      return true;
    });
    return () => sub.remove();
  }, []);

  const [viewable] = useState(() => ({ viewableItems }: { viewableItems: { item?: number }[] }) => {
    const item = viewableItems[0]?.item;
    if (item !== undefined) setIndex(item);
  });

  const column = Math.min(width, 520);
  const card = Math.min(width - 56, 340);
  const { accent, fill, onFill, rule } = c;
  const button = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(sky.get(), [1, 2], [SUN, fill]) }));
  const buttonText = useAnimatedStyle(() => ({ color: interpolateColor(sky.get(), [1, 2], ["#231703", onFill]) }));
  const skip = useAnimatedStyle(() => ({ opacity: interpolate(sky.get(), [1, 1.5], [1, 0], "clamp") }));
  const { sway, trail } = useLanternMotion(day);
  const renderPage = useCallback(
    ({ item }: { item: number }) => (
      <WelcomePage
        item={item}
        playing={index === item}
        sky={sky}
        day={day}
        sway={sway}
        trail={trail}
        width={width}
        height={height}
        horizon={horizon}
        edges={edges}
        onMeasure={measure}
        city={city}
        card={card}
        column={column}
        top={insets.top}
        bottom={insets.bottom}
      />
    ),
    [index, sky, day, sway, trail, width, height, horizon, edges, measure, city, card, column, insets.top, insets.bottom],
  );
  return (
    <Animated.View entering={motion.reduced ? undefined : FadeIn.duration(200)} exiting={motion.reduced ? undefined : FadeOut.duration(220)} style={[StyleSheet.absoluteFill, { backgroundColor: NIGHT.ground }]} accessibilityViewIsModal>
      <StatusBar style="light" />
      <Scene sky={day} width={width} horizon={horizon} top={insets.top} />

      <Animated.FlatList
        ref={list}
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={PAGES}
        keyExtractor={String}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onViewableItemsChanged={viewable}
        viewabilityConfig={VIEWABILITY}
        renderItem={renderPage}
      />

      <Animated.View style={[styles.skip, { top: insets.top + 4 }, skip]} pointerEvents={index >= DAWN ? "none" : "auto"} accessibilityElementsHidden={index >= DAWN} importantForAccessibility={index >= DAWN ? "no-hide-descendants" : "auto"}>
        <Pressable onPress={skipTo} accessibilityRole="button" hitSlop={8} style={({ pressed }) => [styles.skipButton, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[ts.label, { color: NIGHT.ink }]}>{t.welcomeSkip}</Text>
        </Pressable>
      </Animated.View>

      <View style={[styles.controls, { bottom: insets.bottom + 18, width: column }]} pointerEvents="box-none">
        <View style={styles.dots} accessible accessibilityRole="progressbar" accessibilityLabel={t.welcomeStep(num(index + 1), num(PAGES.length))}>
          {PAGES.map((i) => (
            <Dot key={i} at={i} sky={sky} on={accent} off={rule} />
          ))}
        </View>
        <Press onPress={() => (last ? done() : go(index + 1))} accessibilityRole="button" to={0.97}>
          <Animated.View style={[styles.button, button]}>
            <Animated.Text style={[ts.button, buttonText]}>{last ? t.welcomeStart : t.welcomeNext}</Animated.Text>
          </Animated.View>
        </Press>
      </View>
    </Animated.View>
  );
}

/** Which way the pages travel as `sky` grows. */
const DIR = I18nManager.isRTL ? 1 : -1;

const WelcomePage = memo(function WelcomePage({
  item,
  playing,
  sky,
  day,
  sway,
  trail,
  width,
  height,
  horizon,
  edges,
  onMeasure,
  city,
  card,
  column,
  top,
  bottom,
}: {
  item: number;
  playing: boolean;
  sky: SharedValue<number>;
  day: SharedValue<number>;
  sway: SharedValue<number>;
  trail: SharedValue<number>;
  width: number;
  height: number;
  horizon: number;
  edges: number[];
  onMeasure: (page: number, need: number) => void;
  city: number;
  card: number;
  column: number;
  top: number;
  bottom: number;
}) {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const night = item < 2;
  const ink = night ? NIGHT.ink : c.ink;
  const muted = night ? NIGHT.muted : c.muted;
  const ground = night ? NIGHT.ground : c.paper;
  // A ground that has risen takes the city's clear band first, then the drawing above it.
  const clear = Math.max(0, city - (horizon - edges[item]));
  const skyRoom = edges[item] - ARC - top - 48 - clear;
  // Between two pages the ground moves with the finger, so their edges stay level.
  const rise = useAnimatedStyle(() => ({ top: interpolate(sky.get(), PAGES, edges, "clamp") - ARC }));
  return (
    <View style={{ width, height }} accessible={false}>
      <Lanterns sky={day} sway={sway} trail={trail} width={width} cardTop={top + 48} cardHeight={skyRoom} cardWidth={card} />
      <Drift sky={sky} at={item} by={0} shrink style={[styles.sky, { top: top + 48, height: skyRoom }]}>
        {item === DAWN ? (
          <Text style={[styles.mark, { color: "#111830", fontSize: Math.min(92, skyRoom * 0.34), lineHeight: Math.min(92, skyRoom * 0.34) * 1.9, marginBottom: clear }]} accessibilityLabel={t.appName}>
            تلاوة
          </Text>
        ) : (
          <MushafDemo
            hide={item === 1}
            playing={playing}
            width={card}
            maxHeight={skyRoom - 40}
            label={[t.welcomeListening, t.hideMode, "", t.welcomeFlagged][item]}
            flagged={item === 3 ? FLAGGED : undefined}
          />
        )}
      </Drift>
      <Animated.View style={[styles.ground, rise]}>
        <Svg width={width} height={ARC + 2} style={styles.arc}>
          <Path d={`M0 ${ARC} Q${width / 2} ${-ARC * 0.55} ${width} ${ARC} V${ARC + 2} H0 Z`} fill={ground} />
          {night ? <Path d={`M0 ${ARC} Q${width / 2} ${-ARC * 0.55} ${width} ${ARC}`} stroke={SUN} strokeOpacity={item === 0 ? 0.35 : 0.7} strokeWidth={1} fill="none" /> : null}
        </Svg>
        <View style={[styles.fill, { backgroundColor: ground }]}>
          <Drift sky={sky} at={item} by={width * 0.3} style={[styles.copy, { width: column, paddingBottom: bottom + CONTROLS }]}>
            <ScrollView contentContainerStyle={styles.scroll} alwaysBounceVertical={false}>
              {/* A little more than the words themselves, so a ground that rises for them leaves air above the title. */}
              <View style={styles.words} onLayout={(e) => onMeasure(item, Math.ceil(e.nativeEvent.layout.height) + 12)}>
                <Text style={[ts.display, { color: ink }]} accessibilityRole="header">
                  {[t.welcomeListen, t.welcomeHide, t.welcomeYours, t.welcomeShare][item]}
                </Text>
                {item === 3 ? (
                  <ShareChoice />
                ) : item === 2 ? (
                  <View style={styles.promises}>
                    <Pledge icon="offline" title={t.welcomeOffline} body={t.welcomeOfflineBody} />
                    <Pledge icon="lock" title={t.welcomePrivate} body={t.welcomePrivateBody} />
                    <Pledge icon="none" title={t.welcomeFree} body={t.welcomeFreeBody} />
                  </View>
                ) : (
                  <Text style={[ts.body, !rtl && styles.body, { color: muted }]}>{[t.welcomeListenBody, t.welcomeHideBody][item]}</Text>
                )}
              </View>
            </ScrollView>
          </Drift>
        </View>
      </Animated.View>
    </View>
  );
});

/**
 * A page's content, moving a little further than the page it sits on: it arrives from further out and settles as the
 * page centres, and fades toward the edges. `shrink` also has it grow into place.
 */
function Drift({ sky, at, by, shrink, style, children }: { sky: SharedValue<number>; at: number; by: number; shrink?: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const still = motion.reduced;
  const drift = useAnimatedStyle(() => {
    const d = sky.get() - at;
    const far = Math.min(1, Math.abs(d));
    return {
      opacity: 1 - far * 0.9,
      transform: still ? [] : [{ translateX: d * by * DIR }, { scale: shrink ? 1 - far * 0.1 : 1 }],
    };
  });
  return <Animated.View style={[style, drift]}>{children}</Animated.View>;
}

/** A page dot: it stretches as its page comes in, and takes the day's colours on the last page. */
function Dot({ at, sky, on, off }: { at: number; sky: SharedValue<number>; on: string; off: string }) {
  const dot = useAnimatedStyle(() => {
    const near = 1 - Math.min(1, Math.abs(sky.get() - at));
    const day = Math.min(1, Math.max(0, sky.get() - 1));
    return {
      width: 7 + near * 15,
      backgroundColor: interpolateColor(near, [0, 1], [interpolateColor(day, [0, 1], ["rgba(243,236,221,0.3)", off]), interpolateColor(day, [0, 1], [SUN, on])]),
    };
  });
  return <Animated.View style={[styles.dot, dot]} />;
}

/** Al-Fātiḥah's ٱلْمُسْتَقِيمَ, the share page's flagged word. */
const FLAGGED = 19;

/** The share page's choice: what is sent, the switch, and that Settings can change it later. */
function ShareChoice() {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const on = useSetting("share") !== "no";
  return (
    <>
      <Text style={[ts.body, !rtl && styles.body, { color: c.muted }]}>{t.welcomeShareBody}</Text>
      <View style={[styles.choice, { backgroundColor: c.raised, borderColor: c.rule }]}>
        <Text style={[ts.button, styles.grow, { color: c.ink }]}>{t.shareFlagged}</Text>
        <Switch value={on} onValueChange={(v) => setSettings({ share: v ? "yes" : "no" })} trackColor={{ true: c.fill }} accessibilityLabel={t.shareFlagged} />
      </View>
      <View style={styles.later}>
        <Icon name="gear" color={c.muted} size={16} />
        <Text style={[ts.small, styles.grow, { color: c.muted }]}>{t.welcomeChangeLater}</Text>
      </View>
    </>
  );
}

/** One thing Tilawa promises, on the third page. */
function Pledge({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const { c } = useColors();
  const { rtl } = useI18n();
  const ts = typeScale(rtl);
  return (
    <View style={styles.promise} accessible>
      <View style={[styles.promiseIcon, { backgroundColor: c.wash }]}>
        <Icon name={icon} color={c.accent} size={20} />
      </View>
      <View style={styles.promiseText}>
        <Text style={[ts.button, { color: c.ink }]}>{title}</Text>
        <Text style={[ts.small, { color: c.muted }]}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", top: 0, left: 0 },
  sky: { position: "absolute", left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  mark: { fontFamily: fonts.quran, textAlign: "center" },
  ground: { position: "absolute", left: 0, right: 0, bottom: 0 },
  arc: { marginBottom: -1 },
  fill: { flex: 1, alignItems: "center" },
  copy: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center" },
  words: { paddingHorizontal: 28, gap: 10 },
  body: { fontSize: 17, lineHeight: 25 },
  promises: { gap: 14, paddingTop: 6 },
  promise: { flexDirection: "row", alignItems: "center", gap: 14 },
  promiseIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  promiseText: { flex: 1, gap: 1 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, marginTop: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  grow: { flex: 1 },
  later: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  skip: { position: "absolute", right: 12 },
  skipButton: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  controls: { position: "absolute", alignSelf: "center", paddingHorizontal: 24, gap: 20 },
  dots: { flexDirection: "row", gap: 7, alignSelf: "center", height: 8, alignItems: "center" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  button: { minHeight: 56, borderRadius: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
});
