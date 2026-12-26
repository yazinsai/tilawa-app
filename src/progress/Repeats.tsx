/** The mistakes that keep coming back, in one list: what was missed, where, how often, and a way back to it. */
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { quran } from "../quran/data";
import { MissedMark } from "../reader/missed";
import { openPage } from "../reader/nav";
import { reciteStore } from "../recite/store";
import { useI18n } from "../ui/i18n";
import { Card, Divider } from "../ui/Screen";
import { fonts, type as typeScale, useColors } from "../ui/theme";
import { useRepeats } from "./recall";
import type { Repeat } from "./recall";

/** Shown before "Show all". */
const FEW = 5;
/** The words of a passage that fit its row. */
const WORDS = 3;

/** Opens the page with its words in view, at the first one missed. */
const goTo = ({ from }: Repeat) => {
  reciteStore.dispatch({ type: "hide", on: false });
  reciteStore.dispatch({ type: "reveal", g: from });
  openPage(quran.pageOfG(from));
};

export function Repeats() {
  const { c } = useColors();
  const { t, rtl, lang, num } = useI18n();
  const ts = typeScale(rtl);
  const all = useRepeats();
  const [open, setOpen] = useState(false);
  if (!all.length) return <Text style={[ts.small, { color: c.muted }]}>{t.repeatsNone}</Text>;
  return (
    <Card>
      {all.slice(0, open ? undefined : FEW).map((r, i) => {
        const [first, last] = [quran.ayahOfG(r.from), quran.ayahOfG(r.to)];
        const surah = quran.surahs[first.s - 1];
        const words = Array.from({ length: Math.min(WORDS, r.to - r.from + 1) }, (_, k) => quran.wordText(r.from + k)).join(" ");
        const place = `${lang === "ar" ? surah.nameAr : surah.nameEn} ${num(first.a)}${last.s === first.s && last.a > first.a ? `–${num(last.a)}` : ""}`;
        return (
          <View key={r.from}>
            {i ? <Divider /> : null}
            <Pressable onPress={() => goTo(r)} accessibilityRole="button" accessibilityHint={t.showOnPage} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={styles.grow}>
                <Text style={[ts.body, { color: c.ink }]}>{place}</Text>
                <Text style={[ts.small, { color: c.muted }]}>{t.missedOf(num(r.missed), num(r.sessions))}</Text>
              </View>
              <View style={styles.words}>
                <MissedMark level={r.level} color={c.missed} />
                {/* Spaces either side: Android clips the Mushaf face's overhanging marks to the text's own width. */}
                <Text numberOfLines={1} style={[styles.text, { color: c.ink }]}>{`\u00A0${words}${r.to - r.from >= WORDS ? "\u00A0…" : ""}\u00A0`}</Text>
              </View>
            </Pressable>
          </View>
        );
      })}
      {all.length > FEW && !open ? (
        <>
          <Divider />
          <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={styles.row}>
            <Text style={[ts.body, { color: c.accent }]}>{t.showAll(num(all.length))}</Text>
          </Pressable>
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 64, paddingHorizontal: 16, paddingVertical: 10 },
  grow: { flex: 1, gap: 2 },
  words: { flexShrink: 1, maxWidth: "62%" },
  text: { fontFamily: fonts.quran, fontSize: 22, lineHeight: 48, writingDirection: "rtl" },
});
