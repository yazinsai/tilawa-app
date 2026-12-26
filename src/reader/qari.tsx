/** Hearing a qari in the reader: the button on a mistake's or note's sheet, and the choice of reciter in Settings. */
import { useEffect } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { hearWord, stopHearing, useHearing } from "../qari";
import { RECITERS, reciterOf } from "../qari/reciters";
import { useI18n } from "../ui/i18n";
import { Icon } from "../ui/icons";
import { Press } from "../ui/Press";
import { Card, Divider, Section, Toggle } from "../ui/Screen";
import { setSettings, useSetting, useSettings } from "../ui/settings";
import { radius, TOUCH, type as typeScale, useColors } from "../ui/theme";

/**
 * Plays word `g` by the chosen qari, and stops it. The line under it names him and where the recording comes from, or
 * says why more than the word plays, or nothing does. Closing the sheet (`open`) stops him.
 */
export function HearQari({ g, open }: { g: number; open: boolean }) {
  const { c } = useColors();
  const { t, rtl, lang } = useI18n();
  const ts = typeScale(rtl);
  const reciter = reciterOf(useSetting("qari"));
  const hearing = useHearing();
  const status = hearing.status !== "idle" && hearing.g === g ? hearing.status : "idle";
  useEffect(() => (open ? stopHearing : undefined), [open]);
  const busy = status === "loading" || status === "playing";
  const problem = status === "offline" ? t.qariOffline : status === "failed" ? t.qariFailed : null;
  // Android reads the line out as it changes; iOS has to be told.
  useEffect(() => {
    if (problem && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(problem);
  }, [problem]);
  const more = hearing.status === "playing" && status === "playing" && !hearing.alone;
  return (
    <View style={styles.hear}>
      <Press
        onPress={() => (busy ? stopHearing() : void hearWord(g))}
        accessibilityRole="button"
        accessibilityHint={t.qariFrom(reciter[lang])}
        accessibilityState={{ busy: status === "loading" }}
        to={0.975}
        style={[styles.button, { backgroundColor: c.wash }]}
      >
        <Icon name={busy ? "stop" : "sound"} color={c.accent} />
        <Text style={[ts.button, { color: c.accent }]}>{status === "loading" ? t.qariLoading : status === "playing" ? t.qariStop : t.hearQari}</Text>
      </Press>
      <Text accessibilityLiveRegion="polite" style={[ts.small, styles.line, { color: problem ? c.checker : c.muted }]}>
        {problem ?? (more ? t.qariMore : t.qariFrom(reciter[lang]))}
      </Text>
    </View>
  );
}

/** Settings: who recites, whether he follows the reader's attempt in Teacher mode, and what that sends. */
export function QariSettings() {
  const { c } = useColors();
  const { t, rtl, lang } = useI18n();
  const ts = typeScale(rtl);
  const { qari, teacher, teacherQari } = useSettings();
  const chosen = reciterOf(qari);
  return (
    <Section title={t.qari}>
      <Card>
        <View accessibilityRole="radiogroup" accessibilityLabel={t.qari}>
          {RECITERS.map((r) => {
            const on = r === chosen;
            return (
              <View key={r.id}>
                <Pressable onPress={() => setSettings({ qari: r.id })} accessibilityRole="radio" accessibilityState={{ checked: on }} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={[ts.body, styles.grow, { color: c.ink }]}>{r[lang]}</Text>
                  <View style={[styles.radio, { borderColor: on ? c.accent : c.rule }]}>{on ? <View style={[styles.dot, { backgroundColor: c.accent }]} /> : null}</View>
                </Pressable>
                <Divider />
              </View>
            );
          })}
        </View>
        <Toggle label={t.teacherQari} help={t.teacherQariHelp} value={teacherQari} disabled={!teacher} onChange={(on) => setSettings({ teacherQari: on })} />
      </Card>
      <Text style={[ts.small, styles.foot, { color: c.muted }]}>{t.qariNote}</Text>
    </Section>
  );
}

const styles = StyleSheet.create({
  hear: { gap: 6 },
  button: { flexDirection: "row", gap: 10, minHeight: TOUCH + 8, borderRadius: radius.control + 2, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  line: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 },
  grow: { flex: 1 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.6, alignItems: "center", justifyContent: "center" },
  dot: { width: 11, height: 11, borderRadius: 5.5 },
  foot: { paddingHorizontal: 4 },
});
