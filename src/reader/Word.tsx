import { memo, useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { reciteStore, useWordFlags } from "../recite/store";
import { W } from "../recite/state";
import { motion } from "../ui/motion";
import { CLEAR, fonts } from "../ui/theme";
import { follow, reveal } from "./follow";
import { tajweedPieces } from "./tajweed";
import type { Scheme } from "./tajweed";
import { coloured, tajweedStyle } from "./TajweedText";
import type { Palette } from "../ui/theme";

export type WordProps = {
  g: number;
  text: string;
  marker?: boolean;
  size: number;
  lineHeight: number;
  c: Palette;
  onMistake?: (g: number) => void;
  /** What a screen reader calls a marked word that hide mode keeps hidden (its text would give it away). */
  hiddenMistake?: string;
  /** What a screen reader adds to a word carrying a pronunciation note. */
  noteHint?: string;
  /** Index in its line, for `onWidth`. */
  i?: number;
  onWidth?: (i: number, width: number) => void;
  /** Colour its letters by tajweed rule, in this theme's colours. */
  tajweed?: Scheme;
};

/** A word the reciter's voice or the checker has touched, or that hide mode covers, keeps its one colour. */
const ONE_COLOUR = W.current | W.said | W.hidden | W.uncovered | W.mistake | W.note;

/**
 * Android's ReactTextView falls into TextView.onDraw() on first draw and after every setText/color update (Fabric
 * applies state/padding after layout, leaving mLayout null), and TextView.onDraw() clips strictly to
 * [compoundPaddingLeft .. width - compoundPaddingRight] — ignoring paddingHorizontal. DigitalKhatt glyphs overhang
 * their advance width by up to +0.250em on the right (initial كـ) and +0.259em on the left (word-end tanwin and waqf
 * marks). Flanking each word on Android with two non-breaking spaces in the bundled display font (Bricolage Grotesque,
 * NBSP advance = 0.208em) at 0.75× font size widens the TextLayout itself by 0.312em on each side without touching
 * DigitalKhatt's Arabic shaping or vertical metrics, and negative marginHorizontal pulls the box back to exact width.
 */
const GUARD = "\u00A0\u00A0";
const GUARD_SCALE = 0.75;
const GUARD_WIDTH = 2 * 0.208 * GUARD_SCALE;

/**
 * Text is clipped to its line box, and the font's marks reach 1.74em above the baseline (36:52) and 0.95em below it
 * (24:11). A box this tall holds them all; a negative margin gives the extra height back to the row.
 */
const INK_HEIGHT = 2.7;

/** One layout token. It subscribes to its own `g` only, so a position change re-renders a handful of words. */
export const Word = memo(function Word({ g, text, marker, size, lineHeight, c, onMistake, hiddenMistake, noteHint, i = 0, onWidth, tajweed }: WordProps) {
  const f = useWordFlags(g, marker);
  const hidden = (f & W.hidden) !== 0;
  // A word hide mode uncovers for its mistake shows in the checker colour, so it reads as missed rather than recited.
  const color = hidden ? CLEAR : f & W.uncovered ? c.checker : f & W.current ? c.current : f & W.said ? c.said : c.ink;
  const note = (f & W.note) !== 0;
  // A memorization mistake or a pronunciation note: either one opens its sheet.
  const mistake = (f & (W.mistake | W.note)) !== 0;
  // A hidden word keeps its place on the line but leaves the accessibility tree, unless it carries a mistake to open.
  const unreachable = hidden && !mistake;
  const current = (f & W.current) !== 0;
  const revealed = (f & W.reveal) !== 0;
  const box = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (current && box.current) follow(box.current, g);
  }, [current, g]);
  // Sent here from the summary: scroll to this word once, so a later scroll past it leaves the view alone.
  useEffect(() => {
    if (!revealed || !box.current) return;
    reveal(box.current, g);
    reciteStore.dispatch({ type: "reveal" });
  }, [revealed, g]);
  const pad = size * 0.06;
  const android = Platform.OS === "android";
  const guardWidth = android ? size * GUARD_WIDTH : 0;
  const guardStyle = android ? { fontFamily: fonts.display, fontSize: size * GUARD_SCALE } : undefined;
  const pieces = tajweed && !marker && !(f & ONE_COLOUR) ? tajweedPieces(g) : null;
  const ink = pieces && tajweed ? coloured(pieces, tajweed) : text;
  const inkHeight = Math.max(lineHeight, size * INK_HEIGHT);
  const duration = motion.reduced ? 0 : 160;
  return (
    <View
      ref={box}
      onLayout={onWidth ? (e) => onWidth(i, e.nativeEvent.layout.width) : undefined}
      accessibilityElementsHidden={unreachable}
      importantForAccessibility={unreachable ? "no-hide-descendants" : "auto"}
      style={{ paddingHorizontal: pad }}
    >
      {current ? (
        <Animated.View
          pointerEvents="none"
          entering={motion.reduced ? undefined : FadeIn.duration(120)}
          exiting={motion.reduced ? undefined : FadeOut.duration(150)}
          style={[StyleSheet.absoluteFill, styles.box, { backgroundColor: c.lit }]}
        />
      ) : null}
      {f & W.pointed ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.box, styles.pointed, { borderColor: note ? c.note : c.checker }]} />
      ) : null}
      <Animated.Text
        onPress={mistake && onMistake ? () => onMistake(g) : undefined}
        accessibilityRole={mistake ? "button" : undefined}
        accessibilityLabel={mistake && hidden ? hiddenMistake : android ? text : undefined}
        accessibilityHint={note ? noteHint : undefined}
        style={[
          styles.text,
          pieces && tajweed ? tajweedStyle(tajweed) : undefined,
          {
            fontSize: size,
            lineHeight: inkHeight,
            color,
            marginVertical: (lineHeight - inkHeight) / 2,
            marginHorizontal: android ? -guardWidth : 0,
            transitionProperty: "color",
            transitionDuration: duration,
          },
        ]}
      >
        {android ? (
          <>
            <Text style={guardStyle}>{GUARD}</Text>
            {ink}
            <Text style={guardStyle}>{GUARD}</Text>
          </>
        ) : (
          ink
        )}
      </Animated.Text>
      {note ? (
        <Underline kind="line" color={c.note} size={size} />
      ) : mistake ? (
        <Underline kind="wave" color={c.checker} size={size} />
      ) : f & W.hint ? (
        <Underline kind="dots" color={c.muted} size={size} />
      ) : null}
    </View>
  );
});

/**
 * An underline drawn across the word's width: wavy for a memorization mistake, a soft straight line for a pronunciation
 * note (told apart by shape as well as colour), dotted for a hint.
 */
export function Underline({ kind, color, size }: { kind: "wave" | "line" | "dots"; color: string; size: number }) {
  const [w, setW] = useState(0);
  const h = Math.max(4, size * 0.16);
  const bottom = size * 0.22;
  const step = h * 1.6;
  const n = Math.max(1, Math.floor(w / step));
  return (
    <View pointerEvents="none" style={[styles.under, { bottom, height: h }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={h}>
          {kind === "line" ? (
            <Path d={`M${h / 2} ${h / 2} H${w - h / 2}`} stroke={color} strokeWidth={Math.max(1.5, size * 0.055)} strokeLinecap="round" opacity={0.9} />
          ) : kind === "wave" ? (
            <Path
              d={`M0 ${h / 2} ` + Array.from({ length: n }, () => `q ${step / 4} ${-h / 2} ${step / 2} 0 t ${step / 2} 0`).join(" ")}
              stroke={color}
              strokeWidth={Math.max(1, size * 0.045)}
              fill="none"
              opacity={0.9}
            />
          ) : (
            Array.from({ length: n }, (_, i) => <Circle key={i} cx={step * (i + 0.5)} cy={h / 2} r={Math.max(0.8, size * 0.03)} fill={color} />)
          )}
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 7 },
  pointed: { borderWidth: 2 },
  text: { fontFamily: fonts.quran, textAlign: "center" },
  under: { position: "absolute", left: "8%", right: "8%" },
});
