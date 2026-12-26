import { reloadAppAsync } from "expo";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { deleteSent, reportsAvailable, useSentReports } from "../src/reports";
import type { SentReport } from "../src/reports";
import { CheckingLevelControl, Segmented } from "../src/reader/sheets";
import { langOf, syncDirection, useI18n } from "../src/ui/i18n";
import { Icon } from "../src/ui/icons";
import { Card, Divider, Link, Screen, Section, Toggle } from "../src/ui/Screen";
import { setSettings, useSettings } from "../src/ui/settings";
import { type as typeScale, useColors } from "../src/ui/theme";

export default function Settings() {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const s = useSettings();
  const sent = useSentReports();
  const [expanded, setExpanded] = useState(false);
  return (
    <Screen title={t.settings}>
      <Section>
        <CheckingLevelControl />
        <Card>
          <Toggle label={t.teacherMode} help={t.teacherModeHelp} value={s.teacher} onChange={(teacher) => setSettings({ teacher })} />
          <Divider />
          <Toggle label={t.mistakeSound} help={t.mistakeSoundHelp} value={s.sound} onChange={(sound) => setSettings({ sound })} />
          <Divider />
          <Link label={t.customizeRules} onPress={() => router.push("/pronunciation")} />
        </Card>
      </Section>
      <Section title={t.reading}>
        <Card style={styles.reading}>
          <Text style={[ts.label, { color: c.ink }]}>{t.theme}</Text>
          <Segmented
            value={s.theme}
            options={[
              ["system", t.themeSystem],
              ["light", t.themeLight],
              ["dark", t.themeDark],
            ]}
            onChange={(theme) => setSettings({ theme })}
          />
          <Text style={[ts.label, { color: c.ink }]}>{t.language}</Text>
          <Segmented
            value={s.lang}
            options={[
              ["system", t.langSystem],
              ["en", "English"],
              ["ar", "العربية"],
            ]}
            onChange={(lang) => {
              setSettings({ lang });
              if (syncDirection(langOf(lang))) void reloadAppAsync("Layout direction changed");
            }}
          />
          <Text style={[ts.label, { color: c.ink }]}>{t.readingMode}</Text>
          <Segmented
            value={s.mode}
            options={[
              ["page", t.pageMode],
              ["continuous", t.continuousMode],
            ]}
            onChange={(mode) => setSettings({ mode })}
          />
        </Card>
        <Card>
          <Toggle label={t.missedWords} help={t.missedWordsHelp} value={s.missed} onChange={(missed) => setSettings({ missed })} />
          <Divider />
          <Toggle label={t.missedInHide} help={t.missedInHideHelp} value={s.missed && s.missedInHide} disabled={!s.missed} onChange={(missedInHide) => setSettings({ missedInHide })} />
        </Card>
      </Section>
      <Card>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.row}>
          <Text style={[ts.body, styles.grow, { color: c.ink }]}>{t.moreOptions}</Text>
          <View style={{ transform: [{ rotate: expanded ? "-90deg" : "90deg" }] }}>
            <Icon name="chevron" color={c.muted} size={18} />
          </View>
        </Pressable>
        {expanded && (
          <>
            <Divider />
            <Toggle label={t.mistakeAlerts} help={t.mistakeAlertsHelp} value={s.alerts} onChange={(alerts) => setSettings({ alerts })} />
            <Divider />
            <Toggle label={t.stallPrompt} help={t.stallPromptHelp} value={s.prompt} onChange={(prompt) => setSettings({ prompt })} />
            <Divider />
            <Toggle label={t.backgroundListening} help={t.backgroundListeningHelp} value={s.background} onChange={(background) => setSettings({ background })} />
            <Divider />
            <Toggle
              label={t.shareFlagged}
              help={reportsAvailable ? t.shareFlaggedHelp : t.reportsUnavailable}
              value={reportsAvailable && s.share === "yes"}
              disabled={!reportsAvailable}
              onChange={(on) => setSettings({ share: on ? "yes" : "no" })}
            />
            <View style={styles.note}>
              <Icon name="lock" color={c.muted} size={16} />
              <Text style={[ts.small, styles.grow, { color: c.muted }]}>{t.privacy}</Text>
            </View>
            <Divider />
            <Toggle label={t.debug} help={t.debugHelp} value={s.debug} onChange={(debug) => setSettings({ debug })} />
            <Divider />
            <Link label={t.welcomeAgain} onPress={() => setSettings({ onboarded: false })} />
          </>
        )}
      </Card>
      {sent.length ? (
        <Section title={t.sentReports}>
          <Card>
            {sent.map((r, i) => (
              <View key={r.id}>
                {i ? <Divider /> : null}
                <SentRow report={r} />
              </View>
            ))}
          </Card>
        </Section>
      ) : null}
      <Card>
        {reportsAvailable ? (
          <>
            <Link label={t.feedback} help={t.feedbackHelp} onPress={() => router.push("/feedback")} />
            <Divider />
          </>
        ) : null}
        <Link label={t.about} onPress={() => router.push("/about")} />
      </Card>
    </Screen>
  );
}

/** One sent report: when and what, and Delete, which asks the server to remove it. */
function SentRow({ report }: { report: SentReport }) {
  const { c } = useColors();
  const { t, rtl, lang, num } = useI18n();
  const ts = typeScale(rtl);
  const confirm = () =>
    Alert.alert(t.deleteReport, t.deleteReportConfirm, [
      { text: t.cancel, style: "cancel" },
      {
        text: t.deleteReport,
        style: "destructive",
        onPress: () => deleteSent(report.id).catch((e) => Alert.alert(t.deleteFailed(e instanceof Error ? e.message : String(e)))),
      },
    ]);
  const when = num(new Date(report.at).toLocaleString(lang === "ar" ? "ar" : "en", { dateStyle: "medium", timeStyle: "short" }));
  return (
    <View style={styles.row}>
      <View style={styles.grow}>
        <Text style={[ts.body, { color: c.ink }]}>{t.sentKind[report.kind] ?? t.sentOther}</Text>
        <Text style={[ts.small, { color: c.muted }]}>{when}</Text>
      </View>
      {report.deleteToken ? (
        <Pressable onPress={confirm} accessibilityRole="button" accessibilityLabel={`${t.deleteReport}: ${t.sentKind[report.kind] ?? t.sentOther}, ${when}`} hitSlop={8} style={styles.action}>
          <Text style={[ts.label, { color: c.checker }]}>{t.deleteReport}</Text>
        </Pressable>
      ) : (
        <Text style={[ts.small, { color: c.muted }]}>{t.noDeleteCode}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  reading: { padding: 16, gap: 10 },
  action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  grow: { flex: 1, gap: 2 },
  note: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 14, alignItems: "flex-start" },
});
