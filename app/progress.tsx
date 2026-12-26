import { memo, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { days, heatmap, khatmaPages, lastDays, lastRead, PAGES, startNewKhatma, useProgressVersion } from "../src/progress";
import type { Heat } from "../src/progress";
import { Repeats } from "../src/progress/Repeats";
import { quran } from "../src/quran/data";
import { openPage } from "../src/reader/nav";
import { useI18n } from "../src/ui/i18n";
import { motion } from "../src/ui/motion";
import { Press } from "../src/ui/Press";
import { Card, Divider, Screen, Section } from "../src/ui/Screen";
import { SkyAt } from "../src/ui/Sky";
import { radius, type as typeScale, useColors } from "../src/ui/theme";
import type { Palette } from "../src/ui/theme";

const WEEKS = 12;
/** The khatma panel's height. */
const PANEL = 188;
const JUZ_RANGES = quran.juzStartPage.map((start, i): [number, number] => [start, (quran.juzStartPage[i + 1] ?? PAGES + 1) - 1]);
const LONGEST_JUZ = Math.max(...JUZ_RANGES.map(([a, b]) => b - a + 1));

const heatColor = (h: Heat, c: Palette) => (h === "clean" ? c.accent : h === "few" ? c.gold : h === "many" ? c.checker : c.faint);

/** A figure that counts up to its value in its own leaf component so ticks never re-render the screen or sqlite reads. */
function KhatmaPct({ to, rtl }: { to: number; rtl: boolean }) {
  const { num } = useI18n();
  const [n, setN] = useState(motion.reduced || to === 0 ? to : 0);
  useEffect(() => {
    if (motion.reduced || to === 0) return void setN(to);
    const start = Date.now() + 80;
    const length = 340 + 4 * to;
    let frame = requestAnimationFrame(function tick() {
      const p = Math.min(1, Math.max(0, (Date.now() - start) / length));
      const next = Math.round(to * (1 - (1 - p) ** 3));
      setN((prev) => (prev === next ? prev : next));
      if (p < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return (
    <Text style={[typeScale(rtl).hero, styles.onSky]}>
      {num(motion.reduced ? to : n)}
      {rtl ? "٪" : "%"}
    </Text>
  );
}

const HeatmapGrid = memo(function HeatmapGrid({ heat, hcell, label, c, pageLabel, num }: { heat: Heat[]; hcell: number; label: number; c: Palette; pageLabel: string; num: (v: number | string) => string }) {
  return (
    <View style={styles.juzRows}>
      {JUZ_RANGES.map(([from, to], i) => (
        <View key={i} style={styles.juzRow}>
          <Text style={[styles.juzLabel, { width: label, color: c.muted }]}>{num(i + 1)}</Text>
          {heat.slice(from - 1, to).map((h, j) => (
            <Pressable
              key={j}
              onPress={() => openPage(from + j, true)}
              accessibilityLabel={`${pageLabel} ${from + j}`}
              style={{ width: hcell, height: hcell, borderRadius: 2, backgroundColor: heatColor(h, c) }}
            />
          ))}
        </View>
      ))}
    </View>
  );
});

export default function Progress() {
  const { c } = useColors();
  const { t, rtl, num, lang } = useI18n();
  const ts = typeScale(rtl);
  const { width } = useWindowDimensions();
  const version = useProgressVersion();

  const snapshot = useMemo(() => {
    void version;
    const grid = lastDays(WEEKS * 7);
    return {
      last: lastRead(),
      read: khatmaPages(),
      grid,
      byDay: days(grid[0]),
      heat: heatmap(),
    };
  }, [version]);

  const { last, read, grid, byDay, heat } = snapshot;
  const pct = Math.floor((read / PAGES) * 100);
  const [picked, setPicked] = useState(grid[grid.length - 1]);
  const minutes = (ms = 0) => Math.round(ms / 60_000);
  const max = useMemo(() => Math.max(1, ...grid.map((d) => minutes((byDay.get(d)?.readMs ?? 0) + (byDay.get(d)?.reciteMs ?? 0)))), [grid, byDay]);
  const cell = Math.floor((width - 40 - (WEEKS - 1) * 4) / WEEKS);
  const p = byDay.get(picked);
  const pickedLabel = num(new Date(`${picked}T12:00:00`).toLocaleDateString(lang === "ar" ? "ar" : "en", { weekday: "short", day: "numeric", month: "short" }));

  const label = 22;
  const hcell = Math.floor((width - 40 - label - LONGEST_JUZ * 2) / LONGEST_JUZ);

  const panelW = width - 40;
  const surah = last ? quran.surahOfPage(last.page) : null;

  return (
    <Screen title={t.progress}>
      <View style={styles.top}>
        {/* The khatma as a sky: night at its start, and the sun is up when all 604 pages are read. */}
        <View style={styles.panel} accessible accessibilityRole="progressbar" accessibilityLabel={t.khatma} accessibilityValue={{ min: 0, max: PAGES, now: read }}>
          <SkyAt at={read / PAGES} width={panelW} height={PANEL} />
          <Text style={[ts.label, styles.onSky]}>{t.khatma}</Text>
          <KhatmaPct to={pct} rtl={rtl} />
          <Text style={[ts.small, styles.onSkyMuted]}>{t.khatmaPages(num(read), num(PAGES))}</Text>
        </View>
        <Card>
          {last && surah ? (
            <>
              <View style={styles.lastRow}>
                <View style={styles.grow}>
                  <Text style={[ts.small, { color: c.muted }]}>{t.lastRead}</Text>
                  <Text style={[ts.body, { color: c.ink }]}>
                    {lang === "ar" ? surah.nameAr : surah.nameEn} · {t.page} {num(last.page)}
                  </Text>
                </View>
                <Press onPress={() => openPage(last.page)} accessibilityRole="button" style={[styles.go, { backgroundColor: c.fill }]}>
                  <Text style={[ts.label, { color: c.onFill }]}>{t.continueReading}</Text>
                </Press>
              </View>
              <Divider />
            </>
          ) : null}
          <Pressable
            onPress={() => Alert.alert(t.newKhatma, t.newKhatmaConfirm, [{ text: t.cancel, style: "cancel" }, { text: t.newKhatma, onPress: startNewKhatma }])}
            accessibilityRole="button"
            style={({ pressed }) => [styles.lastRow, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[ts.body, { color: c.accent }]}>{t.newKhatma}</Text>
          </Pressable>
        </Card>
      </View>

      <Section title={t.calendar}>
        <View style={[styles.weeks, { direction: "ltr" }]}>
          {Array.from({ length: WEEKS }, (_, w) => (
            <View key={w} style={styles.week}>
              {grid.slice(w * 7, w * 7 + 7).map((d) => {
                const m = minutes((byDay.get(d)?.readMs ?? 0) + (byDay.get(d)?.reciteMs ?? 0));
                return (
                  <Pressable
                    key={d}
                    onPress={() => setPicked(d)}
                    accessibilityLabel={d}
                    style={{
                      width: cell,
                      height: cell,
                      borderRadius: 6,
                      backgroundColor: m ? c.accent : c.faint,
                      opacity: m ? 0.25 + 0.75 * (m / max) : 1,
                      borderWidth: d === picked ? 2 : 0,
                      borderColor: c.ink,
                    }}
                  />
                );
              })}
            </View>
          ))}
        </View>
        <Text style={[ts.small, { color: c.ink }]}>
          {pickedLabel}: {t.minutesRead} {t.minutes(num(minutes(p?.readMs)))} · {t.minutesRecited} {t.minutes(num(minutes(p?.reciteMs)))}
        </Text>
      </Section>

      <Section title={t.heatmap}>
        <HeatmapGrid heat={heat} hcell={hcell} label={label} c={c} pageLabel={t.page} num={num} />
        <View style={styles.legend}>
          {(["clean", "few", "many", "never"] as Heat[]).map((h) => (
            <View key={h} style={styles.key}>
              <View style={[styles.swatch, { backgroundColor: heatColor(h, c) }]} />
              <Text style={[ts.small, { color: c.muted }]}>{{ clean: t.heatClean, few: t.heatFew, many: t.heatMany, never: t.heatNever }[h]}</Text>
            </View>
          ))}
        </View>
        <Text style={[ts.small, { color: c.muted }]}>{t.heatHint}</Text>
      </Section>

      <Section title={t.repeats}>
        <Repeats />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, gap: 1 },
  top: { gap: 12 },
  panel: { height: PANEL, borderRadius: radius.panel, overflow: "hidden", paddingHorizontal: 22, paddingTop: 20 },
  // The sky is dark at its top in every state, so what sits there stays light in both themes.
  onSky: { color: "#F6F0E2" },
  onSkyMuted: { color: "rgba(246,240,226,0.82)" },
  lastRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 10 },
  go: { minHeight: 40, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  weeks: { flexDirection: "row", gap: 4 },
  week: { gap: 4 },
  juzRows: { gap: 2 },
  juzRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  juzLabel: { fontSize: 10, fontVariant: ["tabular-nums"] },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
