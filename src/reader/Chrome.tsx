/**
 * The reader's chrome: a top bar (surah · juz · page) and a bottom bar (hide, mic, display). The mic is the only
 * filled control. While it listens it turns to the dawn light, and a glow under it rises and falls with the voice.
 */
import { memo, useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut, interpolateColor, LayoutAnimationConfig, useAnimatedStyle, useSharedValue, withSpring, withTiming, ZoomIn } from "react-native-reanimated";
import { quran } from "../quran/data";
import { onLevel } from "../recite/level";
import type { ReciteStatus } from "../recite/state";
import { useI18n } from "../ui/i18n";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { EASE, motion, PRESS_EASE, rise, sink, SPRING } from "../ui/motion";
import { Press } from "../ui/Press";
import { Glow } from "../ui/Sky";
import { CLEAR, type as typeScale, TOUCH } from "../ui/theme";
import type { Palette } from "../ui/theme";

/** The mic's diameter, and the glow's. */
const MIC = 66;
const RING = MIC + 12;
const GLOW = 300;
/** How far the top bar's paper fades out below it. */
const FADE = 22;
/** The top bar's height below the safe area at the default text size (its 44 pt controls); it reports its own. */
export const TOP_BAR = TOUCH + 2;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function IconButton({ icon, label, onPress, c, active }: { icon: IconName; label: string; onPress: () => void; c: Palette; active?: boolean }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={6}
      to={0.88}
      style={[styles.icon, { backgroundColor: active ? c.wash : CLEAR }]}
    >
      {/* An icon that changes (the bookmark) pops in; nothing pops when the bar itself arrives. */}
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={icon} entering={motion.reduced ? undefined : ZoomIn.duration(150)}>
          <Icon name={icon} color={active ? c.accent : c.ink} />
        </Animated.View>
      </LayoutAnimationConfig>
    </Press>
  );
}

/** A bottom-bar control: its icon over one word, so nobody has to guess what the eye does. */
function BarButton({ icon, word, label, onPress, c, active }: { icon: IconName; word: string; label: string; onPress: () => void; c: Palette; active?: boolean }) {
  const { rtl } = useI18n();
  return (
    <Animated.View entering={FadeIn.duration(130)} exiting={FadeOut.duration(90)}>
      <Press
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={active === undefined ? undefined : { selected: active }}
        hitSlop={4}
        to={0.92}
        style={styles.barButton}
      >
        <View style={[styles.barIcon, { backgroundColor: active ? c.wash : CLEAR }]}>
          <Icon name={icon} color={active ? c.accent : c.ink} />
        </View>
        <Text numberOfLines={1} style={[typeScale(rtl).caption, { color: active ? c.accent : c.muted }]}>
          {word}
        </Text>
      </Press>
    </Animated.View>
  );
}

export const TopBar = memo(function TopBar(props: { page: number; top: number; c: Palette; bookmarked: boolean; onHeight: (h: number) => void; onSurahs: () => void; onBookmark: () => void; onProgress: () => void; onSettings: () => void }) {
  const { page, top, c } = props;
  const { t, lang, num, rtl } = useI18n();
  const ts = typeScale(rtl);
  const surah = quran.surahOfPage(page);
  const title = lang === "ar" ? surah.nameAr : surah.nameEn;
  const meta = `${t.juz} ${num(quran.juzOfPage(page))} · ${t.page} ${num(page)}`;
  return (
    <Animated.View entering={rise(-10)} exiting={sink(-10)} style={styles.top}>
      <View style={[styles.topRow, { paddingTop: top, backgroundColor: c.paper }]} onLayout={(e) => props.onHeight(e.nativeEvent.layout.height)}>
        <IconButton icon="list" label={t.surahs} onPress={props.onSurahs} c={c} />
        <Pressable onPress={props.onSurahs} style={styles.title} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${meta}`} accessibilityHint={t.surahs}>
          <Text numberOfLines={1} style={[ts.title, styles.titleText, { color: c.ink }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[ts.small, { color: c.muted }]}>
            {meta}
          </Text>
        </Pressable>
        <IconButton
          icon={props.bookmarked ? "bookmarkFilled" : "bookmark"}
          label={props.bookmarked ? t.removeBookmark : t.bookmark}
          onPress={props.onBookmark}
          c={c}
          active={props.bookmarked ? true : undefined}
        />
        <IconButton icon="chart" label={t.progress} onPress={props.onProgress} c={c} />
        <IconButton icon="gear" label={t.settings} onPress={props.onSettings} c={c} />
      </View>
      {/* The page starts below the bar; scrolled text passes under it, and its paper thins out rather than cutting it off. */}
      <View pointerEvents="none" style={{ height: FADE, backgroundImage: `linear-gradient(to bottom, ${c.paper} 0%, ${c.paper}00 100%)` }} />
    </Animated.View>
  );
});

/** The mic, and the light under it while it listens. */
function Mic({ status, c, label, hint, onPress, onLongPress }: { status: ReciteStatus; c: Palette; label: string; hint?: string; onPress: () => void; onLongPress?: () => void }) {
  const live = status === "listening";
  const busy = status === "loading" || status === "stopping";
  const on = useSharedValue(0);
  const level = useSharedValue(0);
  const bloom = useSharedValue(1);
  const down = useSharedValue(0);
  useEffect(() => {
    on.set(
      withTiming(live ? 1 : 0, {
        duration: motion.reduced ? 0 : 240,
        easing: EASE,
      }),
    );
    if (!live) return void level.set(withTiming(0, { duration: 150 }));
    // One ring of light leaves the mic as it starts to listen.
    if (!motion.reduced) {
      bloom.set(0);
      bloom.set(withTiming(1, { duration: 600, easing: EASE }));
    }
    // With Reduce Motion the light stays on and still.
    if (motion.reduced) return void level.set(0.4);
    return onLevel((v) => level.set(withTiming(v, { duration: 120 })));
  }, [live, on, level, bloom]);
  const glow = useAnimatedStyle(() => ({
    opacity: on.get() * (0.28 + level.get() * 0.5),
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: on.get() * (0.16 + level.get() * 0.3),
    transform: [{ scale: 1.12 + level.get() * 0.4 }],
  }));
  const ring = useAnimatedStyle(() => ({ opacity: 1 - on.get() }));
  const wave = useAnimatedStyle(() => ({
    opacity: (1 - bloom.get()) * 0.55,
    transform: [{ scale: 1 + bloom.get() * 1.5 }],
  }));
  const { fill, light } = c;
  const body = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.get(), [0, 1], [fill, light]),
    transform: [{ scale: 1 - down.get() * 0.07 }],
  }));
  // The mic turns into the stop square: one icon shrinks away as the other grows in.
  const micIcon = useAnimatedStyle(() => ({
    opacity: 1 - on.get(),
    transform: [{ scale: 1 - on.get() * 0.5 }],
  }));
  const stopIcon = useAnimatedStyle(() => ({
    opacity: on.get(),
    transform: [{ scale: 0.5 + on.get() * 0.5 }],
  }));
  return (
    <View style={styles.micSlot}>
      <Animated.View style={[styles.glow, glow]} pointerEvents="none">
        <Glow size={GLOW} color={c.light} />
      </Animated.View>
      <Animated.View style={[styles.ring, { backgroundColor: c.wash }, ring]} pointerEvents="none" />
      <Animated.View style={[styles.halo, { borderWidth: 1.5, borderColor: c.light }, wave]} pointerEvents="none" />
      <Animated.View style={[styles.halo, { backgroundColor: c.light }, halo]} pointerEvents="none" />
      <AnimatedPressable
        onPress={onPress}
        onLongPress={onLongPress}
        onPressIn={() => down.set(withTiming(1, { duration: 55, easing: PRESS_EASE }))}
        onPressOut={() => down.set(withSpring(0, SPRING))}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        style={[styles.mic, body]}
      >
        {/* The touch belongs to the button, not to its icon: the icons change with the status, and a finger on one that
            unmounts never reports lifting, so the tap was lost. */}
        <View style={[StyleSheet.absoluteFill, styles.micFace]} pointerEvents="none">
          {busy ? (
            <ActivityIndicator color={c.onFill} />
          ) : (
            <>
              <Animated.View style={[styles.micIcon, micIcon]}>
                <Icon name="mic" color={c.onFill} size={28} />
              </Animated.View>
              <Animated.View style={[styles.micIcon, stopIcon]}>
                <Icon name="stop" color={c.onLight} size={28} />
              </Animated.View>
            </>
          )}
        </View>
      </AnimatedPressable>
    </View>
  );
}

export const BottomBar = memo(function BottomBar(props: {
  bottom: number;
  c: Palette;
  status: ReciteStatus;
  hide: boolean;
  showSides: boolean;
  onMic: () => void;
  onMicLong?: () => void;
  onStop: () => void;
  onHide: () => void;
  onHint: () => void;
  onDisplay: () => void;
}) {
  const { c, status, hide } = props;
  const { t } = useI18n();
  const live = status === "listening";
  const paused = status === "paused";
  const busy = status === "loading" || status === "stopping";
  return (
    <Animated.View entering={rise(18)} exiting={sink(18)} style={[styles.bottom, { paddingBottom: props.bottom + 4, backgroundColor: c.paper }]} pointerEvents="box-none">
      <View style={styles.side}>
        {props.showSides && <BarButton key="hide" icon={hide ? "eyeOff" : "eye"} word={t.hideWord} label={hide ? t.hideOn : t.hideMode} onPress={props.onHide} c={c} active={hide} />}
      </View>
      <Mic
        status={status}
        c={c}
        label={paused ? t.resumeReciting : live || busy ? t.stopReciting : t.startReciting}
        hint={busy ? t.loadingEngine : undefined}
        onPress={props.onMic}
        onLongPress={props.onMicLong}
      />
      <View style={styles.side}>
        {paused ? (
          <BarButton key="stop" icon="stop" word={t.stopWord} label={t.stopReciting} onPress={props.onStop} c={c} />
        ) : live && hide ? (
          <BarButton key="hint" icon="spark" word={t.hint} label={t.hintLabel} onPress={props.onHint} c={c} />
        ) : props.showSides ? (
          <BarButton key="display" icon="type" word={t.display} label={t.display} onPress={props.onDisplay} c={c} />
        ) : null}
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingBottom: 2,
    gap: 2,
  },
  title: {
    flex: 1,
    alignItems: "flex-start",
    paddingHorizontal: 6,
    minHeight: TOUCH,
    justifyContent: "center",
  },
  titleText: { fontSize: 16, lineHeight: 21 },
  icon: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  bottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 28,
    paddingTop: 4,
  },
  side: {
    width: 72,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
  },
  barButton: {
    minWidth: 64,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  barIcon: {
    width: 48,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  micSlot: {
    width: RING,
    height: RING,
    alignItems: "center",
    justifyContent: "center",
  },
  mic: {
    width: MIC,
    height: MIC,
    borderRadius: MIC / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: {
    position: "absolute",
    width: RING,
    height: RING,
    borderRadius: RING / 2,
  },
  halo: {
    position: "absolute",
    width: MIC,
    height: MIC,
    borderRadius: MIC / 2,
  },
  micFace: { alignItems: "center", justifyContent: "center" },
  micIcon: { position: "absolute" },
  // Centred below the mic, so the light comes up from the bottom edge and only grazes the page.
  glow: {
    position: "absolute",
    width: GLOW,
    height: GLOW,
    left: (RING - GLOW) / 2,
    top: (RING - GLOW) / 2 + 44,
  },
});
