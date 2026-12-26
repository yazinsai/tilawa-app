import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useI18n } from "./i18n";
import { EXIT_EASE, motion, SPRING } from "./motion";
import { Press } from "./Press";
import { SheetBody, useSheetScroll } from "./SheetBody";
import { CLEAR, radius, type as typeScale, useColors, TOUCH } from "./theme";

/**
 * The one sheet whose modal is up. iOS refuses a modal while another is still up, and React Native never asks again:
 * the refused one stays over the reader, invisible, and takes every touch. So a sheet that opens as another closes
 * waits for that one's modal to be gone.
 */
let up: object | null = null;
const waiting = new Set<() => void>();
const setUp = (sheet: object | null) => {
  up = sheet;
  for (const l of [...waiting]) l();
};
const subscribe = (l: () => void) => {
  waiting.add(l);
  return () => void waiting.delete(l);
};

/**
 * A bottom sheet over a dimmed reader. It rises on a spring and leaves the way it came. Dismissed by the scrim, a
 * drag downward, the system back gesture, or its own buttons.
 */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  // The modal outlives `visible` by the length of the exit, and unmounts completely when closed so idle sheets don't
  // keep native Modals, gesture roots, or Reanimated worklets mounted behind the reader.
  const [me] = useState(() => ({}));
  const now = useSyncExternalStore(subscribe, () => up);
  const leave = useCallback(() => {
    if (up === me) setUp(null);
  }, [me]);
  useEffect(() => {
    // Read again: another sheet that was waiting too may have gone first.
    if (visible && !now && !up) setUp(me);
  }, [visible, now, me]);
  useEffect(() => leave, [leave]);
  if (now !== me) return null;
  return <SheetModal visible={visible} onClose={onClose} onGone={leave} title={title}>{children}</SheetModal>;
}

/** `onGone` fires once the sheet has slid away and its modal is down. */
function SheetModal({ visible, onClose, onGone, title, children }: { visible: boolean; onClose: () => void; onGone: () => void; title?: string; children: ReactNode }) {
  const { c } = useColors();
  const { rtl } = useI18n();
  const insets = useSafeAreaInsets();
  const { hitSlop, body } = useSheetScroll();
  const open = useSharedValue(0);
  const drag = useSharedValue(0);
  // Close to a typical sheet's height so the first frame of the entrance starts at the bottom edge, not far off-screen.
  const height = useSharedValue(320);
  const [exited, setExited] = useState(false);
  // Only iOS reports the dismissal (`onDismiss`), and only of a modal that is still mounted. Elsewhere it goes at once.
  useEffect(() => {
    if (exited && Platform.OS !== "ios") onGone();
  }, [exited, onGone]);
  useEffect(() => {
    if (visible) {
      drag.set(0);
      open.set(motion.reduced ? withTiming(1, { duration: 130 }) : withSpring(1, SPRING));
    } else {
      open.set(withTiming(0, { duration: motion.reduced ? 110 : 150, easing: EXIT_EASE }, (done) => done && scheduleOnRN(setExited, true)));
    }
  }, [visible, open, drag]);

  const pan = usePanGesture({
    activeOffsetY: 12,
    failOffsetX: [-24, 24],
    hitSlop,
    onUpdate: (e) => drag.set(Math.max(0, e.translationY)),
    onDeactivate: (e) => {
      if (e.translationY > height.get() * 0.25 || e.velocityY > 800) scheduleOnRN(onClose);
      else drag.set(withSpring(0, SPRING));
    },
  });
  // With Reduce Motion the sheet fades in place instead of travelling.
  const still = motion.reduced;
  const scrim = useAnimatedStyle(() => ({ opacity: open.get() * (1 - Math.min(1, drag.get() / Math.max(1, height.get())) * 0.7) }));
  const card = useAnimatedStyle(() => ({
    opacity: still ? open.get() : 1,
    transform: [{ translateY: (still ? 0 : (1 - open.get()) * height.get()) + drag.get() }],
  }));
  return (
    <Modal visible={!exited} transparent animationType="none" onRequestClose={onClose} onDismiss={onGone} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={styles.root} pointerEvents={visible ? "auto" : "none"}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrim]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View
            onLayout={(e) => height.set(e.nativeEvent.layout.height)}
            style={[styles.card, { backgroundColor: c.sheet, marginTop: insets.top + 8, paddingBottom: insets.bottom + 16 }, card]}
            accessibilityViewIsModal
          >
            <View style={[styles.grip, { backgroundColor: c.rule }]} />
            {title ? <Text style={[typeScale(rtl).title, { color: c.ink }]}>{title}</Text> : null}
            <SheetBody {...body}>{children}</SheetBody>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** The last value that wasn't null: a sheet keeps showing what it held while it slides away. */
export function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}

/** A full-width sheet action. `primary` is filled; the rest are quiet text buttons. */
export function SheetButton({ label, onPress, primary, disabled, tone }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; tone?: "checker" }) {
  const { c } = useColors();
  const { rtl } = useI18n();
  const color = primary ? c.onFill : tone === "checker" ? c.checker : c.accent;
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      to={0.975}
      style={[styles.button, { backgroundColor: primary ? c.fill : CLEAR }]}
    >
      <Text style={[typeScale(rtl).button, { color }]}>{label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  // Shrinks to what the screen leaves under the status bar; its body scrolls from there.
  card: { flexShrink: 1, borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel, paddingHorizontal: 22, paddingTop: 10, gap: 16 },
  grip: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 6 },
  button: { minHeight: TOUCH + 8, borderRadius: radius.control + 2, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
});
