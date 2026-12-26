/** The mistake history in the reader: the mark behind a word missed in earlier sessions, and the sheet it opens. */
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { missesOf, toClear, usePageLevels, useWordHistory } from "../progress/recall";
import type { Level, Result } from "../progress/recall";
import { quran } from "../quran/data";
import { useRecite } from "../recite/store";
import { useI18n } from "../ui/i18n";
import { Divider } from "../ui/Screen";
import { useSetting } from "../ui/settings";
import { Sheet, SheetButton, useLast } from "../ui/Sheet";
import { fonts, radius, type as typeScale, useColors } from "../ui/theme";

/** The words to mark on a page; undefined while marks are off, as they are in hide mode unless the reader asked. */
export function useMissed(page: number): ReadonlyMap<number, Level> | undefined {
  const levels = usePageLevels(page);
  const on = useSetting("missed");
  const inHide = useSetting("missedInHide");
  const hide = useRecite((s) => s.hide);
  return on && (inHide || !hide) ? levels : undefined;
}

/** How much of the word the mark fills, from the bottom up: its height says how strong it is without the colour. */
const FILL = [0, 0.3, 0.62, 1];

/** Like a highlighter drawn behind the word: a low swipe for a word that is coming back, the whole word for one missed often. */
export function MissedMark({ level, color }: { level: Level; color: string }) {
  return <View pointerEvents="none" style={[styles.mark, { height: `${FILL[level] * 100}%`, backgroundColor: color }]} />;
}

/** A marked word's history: how often it was recited and missed, when and how, and what clears its mark. */
export function MissedSheet({ g: live, onClose, onDispute }: { g: number | null; onClose: () => void; onDispute: (r: Result) => void }) {
  const { c } = useColors();
  const { t, rtl, lang, num } = useI18n();
  const ts = typeScale(rtl);
  const g = useLast(live);
  const results = useWordHistory(g);
  const missed = results.filter((r) => r.error);
  const day = (at: number) => num(new Date(at).toLocaleDateString(lang === "ar" ? "ar" : "en", { day: "numeric", month: "short", year: "numeric" }));
  const stats = [
    [t.timesRecited, results.length, c.ink],
    [t.timesMissed, missed.length, c.ink],
    [t.timesToClear, toClear(missesOf(results)), c.ink],
  ] as const;
  return (
    <Sheet visible={live !== null} onClose={onClose} title={t.missedBefore}>
      <View style={[styles.cell, { backgroundColor: c.raised, borderColor: c.rule }]}>
        <Text style={[ts.small, { color: c.muted }]}>{t.expected}</Text>
        <Text style={[styles.word, { color: c.ink }]}>{g === null ? "" : quran.wordText(g)}</Text>
      </View>
      <View style={styles.stats}>
        {stats.map(([label, n, color]) => (
          <View key={label} style={styles.stat} accessible>
            <Text style={[ts.figure, { color }]}>{num(n)}</Text>
            <Text style={[ts.small, styles.center, { color: c.muted }]}>{label}</Text>
          </View>
        ))}
      </View>
      <ScrollView style={styles.list} contentContainerStyle={{ flexGrow: 0 }}>
        {missed.map((r, i) => (
          <View key={r.at}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <View style={styles.grow}>
                <Text style={[ts.body, { color: c.ink }]}>{day(r.at)}</Text>
                <Text style={[ts.small, { color: c.muted }]}>{t.mistakeClass[r.error!] ?? t.otherMistake}</Text>
              </View>
              <Pressable
                onPress={() => {
                  onDispute(r);
                  if (missed.length === 1) onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel={`${t.notAMistake}: ${day(r.at)}`}
                hitSlop={8}
                style={styles.action}
              >
                <Text style={[ts.label, { color: c.checker }]}>{t.missedWrongly}</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
      <Text style={[ts.small, { color: c.muted }]}>{t.missedHow}</Text>
      <SheetButton label={t.close} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  mark: { position: "absolute", left: 1.5, right: 1.5, bottom: 0, borderRadius: 5 },
  word: { fontFamily: fonts.quran, fontSize: 38, lineHeight: 78, textAlign: "center", alignSelf: "stretch" },
  cell: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingTop: 14, paddingHorizontal: 12, alignItems: "center" },
  stats: { flexDirection: "row", justifyContent: "space-between" },
  stat: { alignItems: "center", gap: 2, flex: 1 },
  center: { textAlign: "center" },
  list: { maxHeight: 232 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingVertical: 8 },
  grow: { flex: 1, gap: 2 },
  action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
});
