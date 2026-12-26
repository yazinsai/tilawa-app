import { StyleSheet, Text, View } from "react-native";
import { RULES, tajweedPieces, useTajweed } from "../src/reader/tajweed";
import type { Rule } from "../src/reader/tajweed";
import { coloured, tajweedStyle } from "../src/reader/TajweedText";
import { quran } from "../src/quran/data";
import { useI18n } from "../src/ui/i18n";
import { Card, Divider, Screen, Section, Toggle } from "../src/ui/Screen";
import { setSettings, useSetting } from "../src/ui/settings";
import { fonts, type as typeScale, useColors } from "../src/ui/theme";

/** A word of the Mushaf for each rule, shown with that rule's colour only: [surah, ayah, word]. */
const SAMPLES: Record<Rule, [number, number, number]> = {
  l: [1, 7, 9], // ٱلضَّآلِّينَ
  w: [110, 1, 2], // جَآءَ
  j: [2, 4, 3], // بِمَآ, before أُنزِلَ
  g: [110, 3, 5], // إِنَّهُۥ
  q: [105, 2, 2], // يَجْعَلْ
  h: [1, 7, 1], // صِرَٰطَ
  s: [81, 1, 2], // ٱلشَّمْسُ
};

/** Tajweed colours: the switch, and what each colour says. */
export default function Tajweed() {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const on = useSetting("tajweed");
  const scheme = useTajweed(true);
  return (
    <Screen title={t.tajweedColours}>
      <Section>
        <Card>
          <Toggle label={t.tajweedColours} help={t.tajweedColoursHelp} value={on} onChange={(tajweed) => setSettings({ tajweed })} />
        </Card>
      </Section>
      <Section title={t.tajweedLegend}>
        <Card>
          {RULES.map((rule, i) => {
            const [surah, ayah, word] = SAMPLES[rule];
            const g = quran.gOf({ surah, ayah, word })!;
            const pieces = tajweedPieces(g, rule);
            const { name, term, about } = t.tajweedRules[rule];
            return (
              <View key={rule}>
                {i ? <Divider /> : null}
                <View style={styles.row} accessible accessibilityLabel={[name, term, about].filter(Boolean).join(". ")}>
                  <View style={styles.sample} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Text style={[styles.word, scheme && tajweedStyle(scheme), { color: c.ink }]}>
                      {scheme && pieces ? coloured(pieces, scheme) : quran.wordText(g)}
                    </Text>
                  </View>
                  <View style={styles.grow}>
                    <View style={styles.name}>
                      <Text style={[ts.body, { color: c.ink }]}>{name}</Text>
                      {term ? <Text style={[ts.small, { fontFamily: fonts.arabic, color: c.muted }]}>{term}</Text> : null}
                    </View>
                    <Text style={[ts.small, { color: c.muted }]}>{about}</Text>
                  </View>
                </View>
              </View>
            );
          })}
        </Card>
        <Text style={[ts.small, styles.aside, { color: c.muted }]}>{t.tajweedNote}</Text>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  // Wide enough for the longest sample, so the names line up; the word keeps clear of the box Android clips it to.
  sample: { width: 96, alignItems: "center" },
  word: { fontFamily: fonts.quran, fontSize: 26, lineHeight: 64, textAlign: "center", alignSelf: "stretch" },
  grow: { flex: 1, gap: 2 },
  name: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 10 },
  aside: { paddingHorizontal: 4 },
});
