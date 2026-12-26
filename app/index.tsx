import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { rise, sink } from "../src/ui/motion";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { lastRead, toggleBookmark, useBookmarked } from "../src/progress";
import { useReadingTime } from "../src/progress/reading";
import { useHearing } from "../src/qari";
import { quran } from "../src/quran/data";
import { BottomBar, TOP_BAR, TopBar } from "../src/reader/Chrome";
import { ContinuousView } from "../src/reader/ContinuousView";
import { DebugPanel } from "../src/reader/DebugPanel";
import { holdPhrase, neverFound, placeOf, slotOf } from "../src/reader/feedback";
import { PageView } from "../src/reader/PageView";
import type { PagerHandle } from "../src/reader/PageView";
import { DEV_CLIPS, resumeRecitation, startRecitation, stopRecitation } from "../src/reader/session";
import type { TakeSummary } from "../src/reader/session";
import { DisplaySheet, MistakeSheet, SummarySheet } from "../src/reader/sheets";
import { reportsAvailable } from "../src/reports";
import { ReportSheet, ShareAskSheet } from "../src/reports/ReportSheet";
import type { ReportTarget } from "../src/reports/ReportSheet";
import { groupOf, isPronunciation } from "../src/recite/pronunciation";
import { isSkip, mistakeAt, nextMark } from "../src/recite/state";
import type { MarkKind, Mistake } from "../src/recite/state";
import { MIC_DENIED } from "../src/recite/audio";
import { reciteStore, useRecite } from "../src/recite/store";
import { useI18n } from "../src/ui/i18n";
import { getSettings, setSettings, useSetting } from "../src/ui/settings";
import { fonts, type as typeScale, useColors } from "../src/ui/theme";

/** One sheet at a time. */
type SheetState =
  | { kind: "mistake"; mistake: Mistake }
  | { kind: "summary"; summary: TakeSummary }
  | { kind: "display" }
  | { kind: "report"; target: ReportTarget }
  | { kind: "ask" }
  | null;

/** Where the summary led the reader: a kind of mark, the word of it in view, and its place among them (1-based). */
type Marks = { kind: MarkKind; g: number; at: number; of: number };

/** Height of the bottom bar above the safe area. */
const BAR = 86;
/** How long a new mistake's card stays up. */
const ALERT_MS = 4_000;

export default function Reader() {
  const { c } = useColors();
  const { t, rtl, num, lang } = useI18n();
  const mode = useSetting("mode");
  const fontSize = useSetting("fontSize");
  const debug = useSetting("debug");
  // The page leaves room for the debug strip only; the open panel covers the page, which then scrolls (PageView `cover`).
  const [debugStrip, setDebugStrip] = useState(0);
  const [debugCover, setDebugCover] = useState(0);
  const background = useSetting("background");
  const insets = useSafeAreaInsets();
  // Android's window dimensions sometimes leave out the system bars at launch, which set the page small above a gap.
  const { width, height } = useSafeAreaFrame();
  // The page keeps a band for each bar, so neither covers its first or last line: the mic stays on screen while
  // reciting, and the top bar comes back on a tap. The top bar's height is measured, since Dynamic Type grows it.
  const [topBar, setTopBar] = useState(0);
  const top = topBar || insets.top + TOP_BAR;
  const fit = insets.bottom + BAR + (debug ? debugStrip : 0);
  const cover = debug ? debugCover : 0;
  const bottom = fit + cover;
  const frame = useMemo(() => ({ width, height, top, bottom: fit }), [width, height, top, fit]);
  const scrollFrame = useMemo(() => ({ width, height, top, bottom }), [width, height, top, bottom]);
  const params = useLocalSearchParams<{ page?: string; hide?: string; at?: string }>();
  const pager = useRef<PagerHandle>(null);
  const [initial] = useState(() => Number(params.page) || lastRead()?.page || 1);
  const [page, setPage] = useState(initial);
  const [chrome, setChrome] = useState(true);
  const bookmarked = useBookmarked(page);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [marks, setMarks] = useState<Marks | null>(null);
  /** The last Teacher take stopped without ever finding the reader: a card says so until the next tap or take. */
  const [notFound, setNotFound] = useState(false);
  const status = useRecite((s) => s.status);
  const error = useRecite((s) => s.error);
  const paused = useRecite((s) => s.paused);
  const current = useRecite((s) => s.current);
  const hide = useRecite((s) => s.hide);
  const alertId = useRecite((s) => s.alert?.id);
  const alerted = useRecite((s) => (s.alert ? s.mistakes.get(s.alert.id) : undefined));
  const hold = useRecite((s) => s.hold);
  const held = useRecite((s) => (s.hold ? s.mistakes.get(s.hold.id) : undefined));
  const slot = useRecite((s) => slotOf(s, { marks: !!marks, notFound }));
  // Teacher mode's place: the āyah the tracker has the reader in (the same object all through it), or still finding them.
  const place = useRecite((s) => {
    const p = placeOf(s);
    return p.found ? quran.ayahOfG(p.g) : p.again ? "again" : "finding";
  });
  // Teacher mode's qari: the hold's card says when he recites, and why he couldn't.
  const hearing = useHearing();
  const qari = held && hearing.status !== "idle" && hearing.g === held.g ? hearing.status : undefined;
  const playing = qari === "playing" ? t.holdQari : qari === "loading" ? t.qariLoading : t.holdPlaying;
  const reciting = status === "loading" || status === "listening" || status === "paused" || status === "stopping";

  // Dev only: cold start, from React Native's start to the first page's first frame.
  useEffect(() => {
    if (!__DEV__) return;
    requestAnimationFrame(() => {
      const start = (performance as unknown as { rnStartupTiming: { startTime?: number } }).rnStartupTiming.startTime ?? 0;
      console.log(`[perf] first page ${Math.round(performance.now() - start)} ms after React Native started`);
    });
  }, []);

  // Navigation from other screens: ?page=…&hide=1 (at= makes a repeat visit a new navigation).
  useEffect(() => {
    const p = Number(params.page);
    if (p >= 1 && p <= quran.pageCount) pager.current?.jump(p);
    if (params.hide) reciteStore.dispatch({ type: "hide", on: params.hide === "1" });
  }, [params.page, params.hide, params.at]);

  // Keep the word to recite next in view: the page turns on its last word. A Teacher mode hold keeps its own page.
  const holding = !!hold;
  const pageRef = useRef(page);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  useEffect(() => {
    if (current === undefined) return;
    const p = quran.pageOfG(holding ? current : current + 1);
    if (p !== pageRef.current) pager.current?.follow(p);
  }, [current, holding]);

  useReadingTime(page, reciting);

  // A new mistake's card goes after a few seconds; a newer mistake starts the count again.
  useEffect(() => {
    if (!alertId) return;
    const timer = setTimeout(() => reciteStore.dispatch({ type: "alert" }), ALERT_MS);
    return () => clearTimeout(timer);
  }, [alertId]);

  // Teacher mode's give-up note stays a few seconds, then the reader moves on (the word is kept for review).
  const gaveUp = hold?.phase === "gaveUp";
  /** Held at a skip and not given up on: the card sends the reader back to the first skipped word. */
  const skipped = !!held && isSkip(held.errorClass) && !gaveUp;
  // The held word in its āyah, and where to start again; the card re-renders on each lock while held (`hold.at`).
  const phrase = hold && held ? holdPhrase(reciteStore.get(), hold, held.errorClass, quran) : null;
  useEffect(() => {
    if (!gaveUp) return;
    const timer = setTimeout(() => reciteStore.dispatch({ type: "skip" }), ALERT_MS);
    return () => clearTimeout(timer);
  }, [gaveUp]);

  const stop = useCallback(async () => {
    const summary = await stopRecitation();
    setChrome(true);
    const ask = getSettings().share === "unasked" && reportsAvailable;
    // Hide mode always ends on its summary; a take that heard pronunciation notes, or left words to review, does too.
    // A Teacher take that never found the reader says so instead.
    if (neverFound(reciteStore.get())) setNotFound(true);
    else if (summary.hide || summary.pronunciation?.total || summary.review) setSheet({ kind: "summary", summary });
    else if (ask) setSheet({ kind: "ask" });
  }, []);
  const toggleMic = useCallback(
    async (clip?: string) => {
      if (status === "loading" || status === "listening") return stop();
      if (status === "paused") return resumeRecitation();
      if (status === "stopping") return;
      setChrome(false);
      setMarks(null);
      setNotFound(false);
      await startRecitation(pageRef.current, clip);
      // A take that failed to start (mic denied) brings the bar back, so the mic is there to try again.
      if (reciteStore.get().status === "error") setChrome(true);
    },
    [status, stop],
  );

  // A tap on a marked word also reaches the page's tap gesture; that one shouldn't toggle the chrome.
  const wordTap = useRef(0);
  const openMistake = useCallback((g: number) => {
    const m = mistakeAt(reciteStore.get(), g);
    if (!m) return;
    wordTap.current = Date.now();
    setSheet({ kind: "mistake", mistake: m });
  }, []);
  const toggleChrome = useCallback(() => {
    setNotFound(false);
    // When there are no marked mistakes on screen, toggle immediately with zero timer delay.
    if (reciteStore.get().mistakes.size === 0) return setChrome((v) => !v);
    setTimeout(() => {
      if (Date.now() - wordTap.current < 400) return;
      setChrome((v) => !v);
      setMarks(null);
    }, 32);
  }, []);
  // The summary's counts lead to their words: the first one, then each tap on Next the one after it, round again.
  const showMarks = useCallback((kind: MarkKind, after?: number) => {
    const next = nextMark(reciteStore.get(), kind, after);
    setSheet(null);
    setMarks(next ? { kind, ...next } : null);
    if (!next) return;
    reciteStore.dispatch({ type: "reveal", g: next.g });
    pager.current?.jump(quran.pageOfG(next.g));
  }, []);
  useEffect(() => reciteStore.dispatch({ type: "point", g: marks?.g }), [marks]);
  const onSurahs = useCallback(() => router.push("/surahs"), []);
  const onProgress = useCallback(() => router.push("/progress"), []);
  const onSettings = useCallback(() => router.push("/settings"), []);
  const onBookmark = useCallback(() => toggleBookmark(pageRef.current), []);
  const onDisplay = useCallback(() => setSheet({ kind: "display" }), []);
  const onStop = useCallback(() => void stop(), [stop]);
  const onHide = useCallback(() => reciteStore.dispatch({ type: "hide", on: !reciteStore.get().hide }), []);
  const onHint = useCallback(() => {
    const s = reciteStore.get();
    reciteStore.dispatch({ type: "hint", from: (s.current ?? quran.pageRange(pageRef.current)[0] - 1) + 1, last: quran.wordCount - 1 });
  }, []);
  const onMic = useCallback(() => void toggleMic(), [toggleMic]);
  const devClips = __DEV__ ? (DEV_CLIPS[page] ?? []) : [];
  const closeSheet = () => {
    // The one-time ask follows the summary of the first take.
    if (sheet?.kind === "summary" && getSettings().share === "unasked" && reportsAvailable) setSheet({ kind: "ask" });
    else setSheet(null);
  };

  return (
    <View style={[styles.root, { backgroundColor: c.paper }]}>
      {mode === "continuous" ? (
        <ContinuousView key="continuous" ref={pager} page={page} frame={scrollFrame} size={fontSize} c={c} onPage={setPage} onTap={toggleChrome} onMistake={openMistake} />
      ) : (
        // A new width (the iPad turned) starts the pager again at its page: its scroll offset belongs to the old width.
        <PageView key={`page ${width}`} ref={pager} page={page} frame={frame} cover={cover} c={c} onPage={setPage} onTap={toggleChrome} onMistake={openMistake} />
      )}
      {/* Scrolled text never shows under the status bar. */}
      <View style={[styles.statusBar, { height: insets.top, backgroundColor: c.paper }]} pointerEvents="none" />
      {chrome && !reciting && (
        <TopBar
          page={page}
          top={insets.top}
          c={c}
          bookmarked={bookmarked}
          onHeight={setTopBar}
          onSurahs={onSurahs}
          onBookmark={onBookmark}
          onProgress={onProgress}
          onSettings={onSettings}
        />
      )}
      {slot === "status" ? (
        <Animated.View entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="box-none">
          <View style={[styles.noteCard, { backgroundColor: c.raised, borderColor: c.rule }]}>
          <Text
            accessibilityLiveRegion="polite"
            style={[typeScale(rtl).small, { color: status === "error" ? c.checker : status === "paused" ? c.ink : c.muted, textAlign: "center" }]}
          >
            {status === "error"
              ? error === MIC_DENIED
                ? t.micDenied
                : t.reciteFailed(error ?? "")
              : status === "paused"
                ? `${t.paused[paused ?? "interrupted"]} ${t.tapToResume}`
                : t.loadingEngine}
          </Text>
          {status === "error" && error === MIC_DENIED ? (
            <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" hitSlop={8} style={styles.noteAction}>
              <Text style={[typeScale(rtl).label, { color: c.accent }]}>{t.openSettings}</Text>
            </Pressable>
          ) : status === "paused" && paused === "background" && !background ? (
            <Pressable
              onPress={() => {
                setSettings({ background: true });
                void resumeRecitation();
              }}
              accessibilityRole="button"
              hitSlop={8}
              style={styles.noteAction}
            >
              <Text style={[typeScale(rtl).label, { color: c.accent }]}>{t.keepListening}</Text>
            </Pressable>
          ) : null}
          </View>
        </Animated.View>
      ) : slot === "hold" && hold && held && phrase ? (
        // Teacher mode holds the reader at the mistake: its kind, the word in a few words of its āyah, and where to start
        // again (hide mode's phrase keeps to words already shown).
        <Animated.View key={hold.id} entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="box-none">
          <Pressable
            onPress={() => (gaveUp ? reciteStore.dispatch({ type: "skip" }) : openMistake(held.g))}
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            style={[styles.noteCard, { backgroundColor: c.raised, borderColor: c.rule }]}
          >
            <View style={styles.marks}>
              <View style={[styles.dot, { backgroundColor: c.checker }]} />
              <Text style={[typeScale(rtl).small, { color: c.ink }]}>{t.mistakeClass[held.errorClass] ?? t.otherMistake}</Text>
            </View>
            {hold.phase === "listen" ? (
              <Text style={[typeScale(rtl).small, { color: c.muted, textAlign: "center" }]}>{skipped ? t.holdSkipped : t.holdRestart}</Text>
            ) : null}
            <Text
              style={[styles.holdPhrase, { color: c.muted }]}
              accessibilityLabel={
                held.errorClass === "added_word" || phrase.restart === held.g
                  ? `${t.holdRestart} ${quran.wordText(phrase.restart)}`
                  : t.holdPhrase(quran.wordText(phrase.restart), quran.wordText(held.g))
              }
            >
              {/* Spaces either side: Android clips the Mushaf face's overhanging marks to the text's own width. */}
              {"\u00A0"}
              {phrase.words.map((g, i) => (
                <Text
                  key={g}
                  style={
                    g === held.g && held.errorClass !== "added_word"
                      ? { color: c.checker }
                      : g === phrase.restart
                        ? { color: c.accent, textDecorationLine: "underline" }
                        : null
                  }
                >
                  {(i ? " " : "") + quran.wordText(g)}
                </Text>
              ))}
              {"\u00A0"}
            </Text>
            {hold.phase === "listen" ? null : (
              <Text style={[typeScale(rtl).small, { color: c.muted, textAlign: "center" }]}>{hold.phase === "play" ? playing : t.holdGaveUp}</Text>
            )}
            {qari === "offline" || qari === "failed" ? (
              <Text style={[typeScale(rtl).small, { color: c.muted, textAlign: "center" }]}>{qari === "offline" ? t.qariOffline : t.qariFailed}</Text>
            ) : null}
            {gaveUp ? null : (
              <Pressable onPress={() => reciteStore.dispatch({ type: "skip" })} accessibilityRole="button" hitSlop={8} style={styles.noteAction}>
                <Text style={[typeScale(rtl).label, { color: c.accent }]}>{t.skip}</Text>
              </Pressable>
            )}
          </Pressable>
        </Animated.View>
      ) : slot === "alert" && alerted ? (
        // The mistake as it shows: its kind and the word that was expected (only that word, so hide mode gives nothing
        // further away). Tap for its sheet.
        <Animated.View key={alerted.id} entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="box-none">
          <Pressable
            onPress={() => {
              reciteStore.dispatch({ type: "alert" });
              openMistake(alerted.g);
            }}
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            style={[styles.noteCard, styles.marks, { backgroundColor: c.raised, borderColor: c.rule }]}
          >
            <View style={[styles.dot, { backgroundColor: isPronunciation(alerted.errorClass) ? c.note : c.checker }]} />
            <Text style={[typeScale(rtl).small, { color: c.ink }]}>
              {isPronunciation(alerted.errorClass)
                ? (t.noteTitle[groupOf(alerted.errorClass) === "letters" ? "letters" : alerted.errorClass] ?? t.pronunciation)
                : (t.mistakeClass[alerted.errorClass] ?? t.otherMistake)}
            </Text>
            {alerted.errorClass !== "added_word" ? (
              // Spaces either side: Android clips the Mushaf face's overhanging marks to the text's own width.
              <Text style={[styles.alertWord, { color: c.ink }]}>{`\u00A0${quran.wordText(alerted.g)}\u00A0`}</Text>
            ) : null}
          </Pressable>
        </Animated.View>
      ) : slot === "place" ? (
        // Teacher mode, between holds: whether the tracker has found the reader, and the āyah it has them in.
        <Animated.View key="place" entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="none">
          <View style={[styles.noteCard, styles.marks, { backgroundColor: c.raised, borderColor: c.rule }]}>
            <View style={[styles.dot, { backgroundColor: typeof place === "string" ? c.muted : c.accent }]} />
            <Text accessibilityLiveRegion="polite" style={[typeScale(rtl).small, { color: typeof place === "string" ? c.muted : c.ink, flexShrink: 1 }]}>
              {place === "finding"
                ? t.placeFinding
                : place === "again"
                  ? t.placeAgain
                  : t.placeAt(lang === "ar" ? quran.surahs[place.s - 1].nameAr : quran.surahs[place.s - 1].nameEn, num(place.a))}
            </Text>
          </View>
        </Animated.View>
      ) : slot === "notFound" ? (
        <Animated.View key="notFound" entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="none">
          <View style={[styles.noteCard, { backgroundColor: c.raised, borderColor: c.rule }]}>
            <Text accessibilityLiveRegion="polite" style={[typeScale(rtl).small, { color: c.ink, textAlign: "center" }]}>
              {t.notFoundTitle}
            </Text>
            <Text style={[typeScale(rtl).small, { color: c.muted, textAlign: "center" }]}>{t.notFoundBody}</Text>
          </View>
        </Animated.View>
      ) : slot === "marks" && marks ? (
        <Animated.View entering={rise(10)} exiting={sink(10)} style={[styles.note, { bottom: bottom + 10 }]} pointerEvents="box-none">
          <View style={[styles.noteCard, styles.marks, marks.of > 1 && { paddingEnd: 6 }, { backgroundColor: c.raised, borderColor: c.rule }]}>
            <View style={[styles.dot, { backgroundColor: marks.kind === "mistake" || marks.kind === "review" ? c.checker : c.note }]} />
            <Text accessibilityLiveRegion="polite" style={[typeScale(rtl).small, { color: c.ink }]}>
              {t.markStep(marks.kind === "mistake" ? t.mistake : marks.kind === "review" ? t.review : t.groups[marks.kind].name, num(marks.at), num(marks.of))}
            </Text>
            {marks.of > 1 ? (
              <Pressable onPress={() => showMarks(marks.kind, marks.g)} accessibilityRole="button" hitSlop={8} style={styles.noteAction}>
                <Text style={[typeScale(rtl).label, { color: c.accent }]}>{t.next}</Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
      {debug && <DebugPanel bottom={insets.bottom + BAR} onStrip={setDebugStrip} onCover={setDebugCover} />}
      {(chrome || reciting) && (
        <BottomBar
          bottom={insets.bottom}
          c={c}
          status={status}
          hide={hide}
          showSides={chrome || status === "listening" || status === "paused"}
          onMic={onMic}
          onMicLong={devClips[0] ? () => toggleMic(devClips[0]) : undefined}
          onStop={onStop}
          onHide={onHide}
          onHint={onHint}
          onDisplay={onDisplay}
        />
      )}
      <MistakeSheet
        mistake={sheet?.kind === "mistake" ? sheet.mistake : null}
        onClose={() => setSheet(null)}
        onDispute={(m) => {
          reciteStore.dispatch({ type: "dispute", id: m.id });
          setSheet({ kind: "report", target: { kind: "dispute", mistakeId: m.id } });
        }}
      />
      <SummarySheet
        summary={sheet?.kind === "summary" ? sheet.summary : null}
        onClose={closeSheet}
        onReportMissed={() => setSheet({ kind: "report", target: { kind: "missed" } })}
        onShow={showMarks}
      />
      <DisplaySheet
        visible={sheet?.kind === "display"}
        onClose={() => setSheet(null)}
        clips={devClips}
        onFeedClip={(clip) => {
          setSheet(null);
          void toggleMic(clip);
        }}
      />
      <ReportSheet target={sheet?.kind === "report" ? sheet.target : null} onClose={() => setSheet(null)} />
      <ShareAskSheet
        visible={sheet?.kind === "ask"}
        onAnswer={(yes) => {
          setSettings({ share: yes ? "yes" : "no" });
          setSheet(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  note: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  noteCard: { alignItems: "center", gap: 2, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  noteAction: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  marks: { flexDirection: "row", gap: 8, minHeight: 44, paddingVertical: 0 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  alertWord: { fontFamily: fonts.quran, fontSize: 22, lineHeight: 44 },
  holdPhrase: { fontFamily: fonts.quran, fontSize: 28, lineHeight: 56, textAlign: "center", writingDirection: "rtl" },
  statusBar: { position: "absolute", top: 0, left: 0, right: 0 },
});
