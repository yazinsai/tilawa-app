/** The reader's sheets: a marked word, the stop summary, and display settings. */
import { router } from "expo-router";
import Slider from "@react-native-community/slider";
import { useEffect, useState } from "react";
import { I18nManager, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { quran } from "../quran/data";
import { CHECKING_PRESETS, enabledGroups, isPronunciation } from "../recite/pronunciation";
import { useRecite } from "../recite/store";
import type { MarkKind, Mistake } from "../recite/state";
import { useI18n } from "../ui/i18n";
import { motion, SPRING } from "../ui/motion";
import { setSettings, useSettings } from "../ui/settings";
import { Press } from "../ui/Press";
import { Card, Link } from "../ui/Screen";
import { Sheet, SheetButton, useLast } from "../ui/Sheet";
import { fonts, radius, type as typeScale, useColors } from "../ui/theme";
import { NoteBody, NotesSummary, usePronunciationSummary } from "./pronunciation";
import type { TakeSummary } from "./session";

/** The segmented control's inner padding. */
const PAD = 3;

export function MistakeSheet({ mistake, onClose, onDispute }: { mistake: Mistake | null; onClose: () => void; onDispute: (m: Mistake) => void }) {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const shown = useLast(mistake);
  const word = shown ? quran.wordText(shown.g) : "";
  const note = !!shown && isPronunciation(shown.errorClass);
  return (
    <Sheet visible={!!mistake} onClose={onClose} title={shown && !note ? (t.mistakeClass[shown.errorClass] ?? t.otherMistake) : undefined}>
      {note ? (
        <NoteBody note={shown} />
      ) : (
        // Only the expected word: what the checker heard is model phonemes (mixed Latin and Arabic), not readable text.
        <View style={[styles.cell, { backgroundColor: c.raised, borderColor: c.rule }]}>
          <Text style={[ts.small, { color: c.muted }]}>{t.expected}</Text>
          <Text style={[styles.word, { color: c.ink }]}>{word}</Text>
        </View>
      )}
      <SheetButton label={t.notAMistake} onPress={() => mistake && onDispute(mistake)} tone="checker" />
      <SheetButton label={t.close} onPress={onClose} />
    </Sheet>
  );
}

/** The stop summary. Tapping the mistakes count or a group of notes leads to those words on the page (`onShow`). */
export function SummarySheet({
  summary: live,
  onClose,
  onReportMissed,
  onShow,
}: {
  summary: TakeSummary | null;
  onClose: () => void;
  onReportMissed: () => void;
  onShow: (kind: MarkKind) => void;
}) {
  const summary = useLast(live);
  const { c } = useColors();
  const { t, rtl, num } = useI18n();
  const ts = typeScale(rtl);
  const pages = summary?.pages ?? [];
  const range = pages.length === 0 ? "—" : pages.length === 1 ? num(pages[0]) : `${num(pages[0])}–${num(pages[pages.length - 1])}`;
  const stats: [string, string, string, (() => void)?][] = summary
    ? [
        [t.wordsRecited, num(summary.words), c.ink],
        // Memorization mistakes only: pronunciation notes are counted below, apart.
        [t.mistakes, num(summary.mistakes), summary.mistakes ? c.checker : c.ink, summary.mistakes ? () => onShow("mistake") : undefined],
        [t.hints, num(summary.hints), c.ink],
        // Teacher mode: the mistakes skipped while held, only when there are some.
        ...(summary.review ? [[t.review, num(summary.review), c.checker, () => onShow("review")] as [string, string, string, () => void]] : []),
        [pages.length === 1 ? t.pageCovered : t.pagesCovered, range, c.ink],
      ]
    : [];
  return (
    <Sheet visible={!!live} onClose={onClose} title={t.summaryTitle}>
      <View style={styles.stats}>
        {stats.map(([label, value, color, show]) =>
          show ? (
            <Press
              key={label}
              onPress={show}
              accessibilityRole="button"
              accessibilityHint={t.showOnPage}
              style={[styles.stat, { backgroundColor: c.faint, borderRadius: radius.control }]}
            >
              <Text style={[ts.figure, { color }]}>{value}</Text>
              <Text style={[ts.small, { color: c.muted }]}>{label}</Text>
            </Press>
          ) : (
            <View key={label} style={styles.stat}>
              <Text style={[ts.figure, { color }]}>{value}</Text>
              <Text style={[ts.small, { color: c.muted }]}>{label}</Text>
            </View>
          ),
        )}
      </View>
      {summary?.pronunciation ? <NotesSummary total={summary.pronunciation.total} byGroup={summary.pronunciation.byGroup} onShow={onShow} /> : null}
      <Pressable onPress={onReportMissed} accessibilityRole="link" style={styles.link}>
        <Text style={[ts.small, { color: c.accent, textDecorationLine: "underline" }]}>{t.reportMissed}</Text>
      </Pressable>
      <SheetButton label={t.done} onPress={onClose} primary />
    </Sheet>
  );
}

export function DisplaySheet({ visible, onClose, clips, onFeedClip }: { visible: boolean; onClose: () => void; clips: string[]; onFeedClip: (clip: string) => void }) {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const { mode, fontSize, theme, tajweed } = useSettings();
  return (
    <Sheet visible={visible} onClose={onClose} title={t.display}>
      <Segmented
        value={mode}
        options={[
          ["page", t.pageMode],
          ["continuous", t.continuousMode],
        ]}
        onChange={(m) => setSettings({ mode: m })}
      />
      <Segmented
        value={theme}
        options={[
          ["system", t.themeSystem],
          ["light", t.themeLight],
          ["dark", t.themeDark],
        ]}
        onChange={(v) => setSettings({ theme: v })}
      />
      <Card>
        <Link label={t.tajweedColours} help={tajweed ? t.on : t.off} onPress={() => {
          onClose();
          router.push("/tajweed");
        }} />
      </Card>
      {mode === "continuous" && (
        <View style={{ gap: 6 }}>
          <Text style={[ts.label, { color: c.muted }]}>{t.fontSize}</Text>
          <Text style={{ fontFamily: fonts.quran, fontSize, lineHeight: fontSize * 2, color: c.ink, textAlign: "center" }}>
            {quran.ayahs[0].words.slice(0, 2).join(" ")}
          </Text>
          <Slider
            minimumValue={20}
            maximumValue={44}
            step={2}
            value={fontSize}
            onSlidingComplete={(v) => setSettings({ fontSize: v })}
            minimumTrackTintColor={c.accent}
            maximumTrackTintColor={c.rule}
            thumbTintColor={c.accent}
            accessibilityLabel={t.fontSize}
          />
        </View>
      )}
      <View style={{ gap: 6 }}>
        <CheckingLevelControl />
        <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }} onPress={() => {
          onClose();
          router.push("/pronunciation");
        }}>
          <Text style={[ts.label, { color: c.accent }]}>{t.customizeRules}</Text>
        </Pressable>
      </View>
      {clips.map((clip) => (
        <SheetButton key={clip} label={`${t.feedClip}: ${clip.replace(".wav", "")}`} onPress={() => onFeedClip(clip)} />
      ))}
    </Sheet>
  );
}

export function CheckingLevelControl() {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const { checkingLevel, pronunciation, pronunciationGroups } = useSettings();
  const summary = usePronunciationSummary();
  const reciting = useRecite((s) => s.status !== "idle" && s.status !== "error");
  const active = pronunciation ? enabledGroups(pronunciationGroups) : [];
  const preset = CHECKING_PRESETS[checkingLevel].groups;
  const matches = active.length === preset.length && active.every((g, i) => g === preset[i]);
  return (
    <View style={{ gap: 8 }}>
      <Text style={[ts.label, { color: c.muted }]}>{t.checkingLevel}</Text>
      <Segmented
        value={checkingLevel}
        options={[["easy", t.levels.easy], ["normal", t.levels.normal], ["strict", t.levels.strict]]}
        onChange={(level) => setSettings({ checkingLevel: level })}
      />
      <Text style={[ts.small, { color: c.muted }]}>{matches ? t.levelHelp[checkingLevel] : t.customChecks(summary)}</Text>
      {reciting && <Text style={[ts.small, { color: c.muted }]}>{t.appliesNext}</Text>}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const { c } = useColors();
  const { rtl } = useI18n();
  // The selected segment is one thumb that slides between the options.
  const [width, setWidth] = useState(0);
  const index = options.findIndex(([v]) => v === value);
  const step = ((width - 2 * PAD) / options.length) * (I18nManager.isRTL ? -1 : 1);
  const at = useSharedValue(index);
  useEffect(() => {
    at.set(motion.reduced ? index : withSpring(index, SPRING));
  }, [index, at]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * step }] }));
  return (
    <View style={[styles.segments, { backgroundColor: c.faint }]} accessibilityRole="radiogroup" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && <Animated.View style={[styles.thumb, { width: Math.abs(step), backgroundColor: c.selected, borderColor: c.rule }, thumb]} />}
      {options.map(([v, label]) => {
        const on = v === value;
        return (
          <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={styles.segment}>
            <Text style={[typeScale(rtl).label, { color: on ? c.ink : c.muted }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  word: { fontFamily: fonts.quran, fontSize: 38, lineHeight: 78, textAlign: "center", alignSelf: "stretch" },
  cell: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingTop: 14, paddingHorizontal: 12, gap: 0, alignItems: "center" },
  stats: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  stat: { alignItems: "center", gap: 2, flex: 1, paddingVertical: 6 },
  link: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  segments: { flexDirection: "row", borderRadius: radius.control, padding: PAD },
  segment: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center" },
  thumb: {
    position: "absolute",
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: radius.control - PAD,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
});
