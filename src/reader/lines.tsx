/** The pieces of a Mushaf page shared by both reading modes: words of a line, surah headers, the basmala. */
import { memo, useCallback, useRef, useState } from "react";
import { PixelRatio, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { quran } from "../quran/data";
import { fonts } from "../ui/theme";
import type { Palette } from "../ui/theme";
import { tajweedPieces } from "./tajweed";
import type { Scheme } from "./tajweed";
import { coloured, tajweedStyle } from "./TajweedText";
import { Word } from "./Word";

export type Ink = { size: number; lineHeight: number; c: Palette; onMistake?: (g: number) => void; hiddenMistake?: string; noteHint?: string; tajweed?: Scheme };

/** Words and āyah markers of a layout line, in reading order. `onWidth` hears each token's width by index. */
export function Tokens({ tokens, ink, onWidth }: { tokens: number[]; ink: Ink; onWidth?: (i: number, w: number) => void }) {
  return tokens.map((tok, i) =>
    tok < 0 ? (
      <Word key={tok} g={~tok} marker text={quran.markerText(~tok)} i={i} onWidth={onWidth} {...ink} />
    ) : (
      <Word key={tok} g={tok} text={quran.wordText(tok)} i={i} onWidth={onWidth} {...ink} />
    ),
  );
}

/** The least a line's letters keep of their width, for their height. */
const NARROWEST = 0.95;

/**
 * A printed line set edge to edge. Some lines are a little wider than the page at the shared size; such a line measures
 * its words and narrows them to fit. Past NARROWEST the letters look warped, so the rest comes off their height too.
 */
export const JustifiedLine = memo(function JustifiedLine({ tokens, ink, width, height, centered }: { tokens: number[]; ink: Ink; width: number; height: number; centered?: boolean }) {
  const widths = useRef<number[]>([]);
  const [scale, setScale] = useState(1);
  const onWidth = useCallback(
    (i: number, w: number) => {
      // Narrowing the line moves its words, and a word's measured width shifts by a pixel with where it lands on the
      // pixel grid. Taking that as a new width would narrow the line again, over and over: the line shakes.
      const settled = Math.abs(w - widths.current[i]) < 1.5 / PixelRatio.get();
      if (!settled) widths.current[i] = w;
      let sum = 0;
      for (let k = 0; k < tokens.length; k++) {
        if (widths.current[k] === undefined) return;
        sum += widths.current[k];
      }
      const fit = sum > width ? width / sum : 1;
      setScale((s) => (Math.abs(s - fit) > 0.002 ? fit : s));
    },
    [tokens.length, width],
  );
  const w = width / scale;
  return (
    <View
      style={[
        styles.line,
        { height, width: w, marginHorizontal: (width - w) / 2, justifyContent: centered ? "center" : "space-between", transform: [{ scaleX: scale }, { scaleY: Math.min(1, scale / NARROWEST) }] },
      ]}
    >
      <Tokens tokens={tokens} ink={ink} onWidth={onWidth} />
    </View>
  );
});

const BASMALA = quran.ayahs[0].words.join(" ");
const basmalaPieces = () => quran.ayahs[0].words.flatMap((text, g) => [...(g ? [{ text: " " }] : []), ...(tajweedPieces(g) ?? [{ text }])]);

/**
 * A surah's opening: its name in a long pointed frame, as the printed Mushaf sets it. The one ornament on the page.
 */
export const SurahHeader = memo(function SurahHeader({ surah, size, height, c }: { surah: number; size: number; height: number; c: Palette }) {
  const name = quran.surahs[surah - 1].nameAr;
  const [w, setW] = useState(0);
  const fh = Math.min(height * 0.8, size * 2);
  const frame = (inset: number) => {
    const top = (height - fh) / 2 + inset;
    const bottom = (height + fh) / 2 - inset;
    const point = fh / 2;
    const x = inset * 1.6 + 0.5;
    return `M${x} ${height / 2} L${x + point - inset} ${top} H${w - x - point + inset} L${w - x} ${height / 2} L${w - x - point + inset} ${bottom} H${x + point - inset} Z`;
  };
  return (
    <View style={[styles.header, { height }]} accessibilityRole="header" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={height} style={StyleSheet.absoluteFill}>
          <Path d={frame(0)} fill={c.wash} stroke={c.gold} strokeWidth={1} strokeOpacity={0.7} />
          <Path d={frame(3.5)} fill="none" stroke={c.gold} strokeWidth={StyleSheet.hairlineWidth} strokeOpacity={0.6} />
          <Circle cx={fh * 0.62} cy={height / 2} r={1.8} fill={c.gold} />
          <Circle cx={w - fh * 0.62} cy={height / 2} r={1.8} fill={c.gold} />
        </Svg>
      )}
      <Text style={[styles.span, { fontSize: size * 0.92, lineHeight: height, color: c.accent }]}>{`سورة ${name}`}</Text>
    </View>
  );
});

export const Basmala = memo(function Basmala({ size, height, c, tajweed }: { size: number; height: number; c: Palette; tajweed?: Scheme }) {
  return (
    <View style={[styles.center, { height }]}>
      <Text accessibilityLabel={tajweed && BASMALA} style={[styles.span, tajweed && tajweedStyle(tajweed), { fontSize: size, lineHeight: height, color: c.ink }]}>
        {tajweed ? coloured(basmalaPieces(), tajweed) : BASMALA}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  center: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  // Spans the row: sized to its own measured width, Android's measure of this font can come up short and push the last
  // word onto a second line that the row's height cuts off.
  span: { flex: 1, fontFamily: fonts.quran, textAlign: "center" },
  line: { flexDirection: "row", alignItems: "center", direction: "rtl" },
});
