/** Glue between a recitation take and the rest of the app: progress, last read, auto-shared reports. */
import { AndroidHaptics, NotificationFeedbackType, notificationAsync, performAndroidHapticsAsync } from "expo-haptics";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { AppState, Platform } from "react-native";
import { RecordingNotificationManager } from "react-native-audio-api";
import { addTime, markPages, recordMemorization, setLastRead } from "../progress";
import { forgetMiss, saveRecall } from "../progress/recall";
import { quran } from "../quran/data";
import { consentFor, reportsAvailable, submit } from "../reports";
import { beep, chime } from "../recite/chime";
import { onLevel } from "../recite/level";
import { stalled, VOICE } from "../recite/prompt";
import { isPronunciation, sessionPolicyForLevel } from "../recite/pronunciation";
import { endOfPassage } from "../recite/reference";
import { isSkip, pageResults, recall, recitedSpans, summary } from "../recite/state";
import type { ReciteState } from "../recite/state";
import { reciteStore } from "../recite/store";
import { cutReport, pauseTake, playAttempt, resumeTake, startTake, stopTake } from "../recite/take";
import { strings } from "../ui/i18n";
import { getSettings, setSettings, subscribeSettings } from "../ui/settings";

export type TakeSummary = ReturnType<typeof summary> & { hide: boolean };

/**
 * Dev clips for the pages they recite (tools/fetch-clip.mjs); the `skip` one carries a skipped-āyah mistake. Release
 * builds leave the clip feed out entirely: Metro folds `__DEV__` before it collects requires, so the clip module and
 * these names never reach the bundle.
 */
export const DEV_CLIPS: Record<number, string[]> = __DEV__
  ? {
      1: ["alafasy-001-001-007.wav"],
      2: ["alafasy-002-001-005.wav", "alafasy-002-001-005-skip-3.wav"],
      // Al-Mulk, for the store screenshots (store/media).
      562: ["alafasy-067-001-012.wav"],
      563: ["alafasy-067-013-030-skip-21.wav"],
    }
  : {};

function contributor() {
  let id = getSettings().contributor;
  if (!id) {
    id = `app-${Math.random().toString(36).slice(2, 12)}`;
    setSettings({ contributor: id });
  }
  return id;
}

// The screen stays awake only while the mic is on (or about to be).
let awake = false;
reciteStore.subscribe(() => {
  const { status } = reciteStore.get();
  const on = status === "loading" || status === "listening";
  if (on === awake) return;
  awake = on;
  if (on) void activateKeepAwakeAsync("recite");
  else deactivateKeepAwake("recite");
});

// A mistake buzzes once, when it first shows, while the mic is live (not a verdict that lands after Stop). Android's
// haptic engine needs no vibrate permission. The sound, if on, plays only when the take's mic started with it, and the
// mic hears silence while it plays (src/recite/chime.ts). Teacher mode stops the reader at a skip with a beep beep
// instead, whatever the sound setting.
let alerted: string | undefined;
reciteStore.subscribe(() => {
  const { alert, status, hold, mistakes } = reciteStore.get();
  if (!alert || alert.id === alerted) return;
  alerted = alert.id;
  if (status !== "listening") return;
  const errorClass = mistakes.get(alert.id)?.errorClass;
  if (hold?.id === alert.id && errorClass && isSkip(errorClass)) beep();
  else if (getSettings().sound) chime();
  if (!getSettings().alerts) return;
  // Android's Reject haptic needs API 30; older phones get the long-press one.
  (Platform.OS === "android"
    ? performAndroidHapticsAsync(Number(Platform.Version) >= 30 ? AndroidHaptics.Reject : AndroidHaptics.Long_Press)
    : notificationAsync(NotificationFeedbackType.Error)
  ).catch(
    (e) => __DEV__ && console.warn("[tilawa] haptic", e),
  );
});

// Teacher mode: a new hold at a wrong word first plays the reader's attempt back, then listens for the retry.
let played: string | undefined;
reciteStore.subscribe(() => {
  const { hold } = reciteStore.get();
  if (hold?.phase !== "play" || hold.id === played) return;
  const { id } = hold;
  played = id;
  playAttempt(id)
    .catch((e) => __DEV__ && console.warn("[tilawa] playback", e))
    .finally(() => reciteStore.dispatch({ type: "heard", id }));
});

// Hide mode's prompt on a stall (src/recite/prompt.ts): the next word as a hint, the same as the Hint button. It runs
// only while it can fire: listening, in hide mode, with a place to prompt from.
let watch: { timer: ReturnType<typeof setInterval>; off: () => void } | undefined;
let moved = 0;
let voiced = 0;
let at: number | undefined;
let hinted = 0;
const syncPrompt = () => {
  const s = reciteStore.get();
  // A move, or a hint from the button, starts the wait again.
  if (s.current !== at || s.hints.size !== hinted) {
    at = s.current;
    hinted = s.hints.size;
    moved = Date.now();
  }
  // Not while the app is away (background listening): the reader can't see a prompt there.
  // Nor while Teacher mode holds the reader: the hold shows them the word.
  const on = s.status === "listening" && s.hide && s.current !== undefined && !s.hold && getSettings().prompt && AppState.currentState === "active";
  if (on === !!watch) return;
  if (watch) {
    clearInterval(watch.timer);
    watch.off();
    watch = undefined;
    return;
  }
  moved = voiced = Date.now();
  watch = {
    off: onLevel((level) => {
      if (level > VOICE) voiced = Date.now();
    }),
    timer: setInterval(() => {
      const now = Date.now();
      if (!stalled(now, moved, voiced)) return;
      moved = now;
      reciteStore.dispatch({ type: "hint", from: reciteStore.get().current! + 1, last: quran.wordCount - 1 });
    }, 500),
  };
};
reciteStore.subscribe(syncPrompt);
subscribeSettings(syncPrompt);
AppState.addEventListener("change", syncPrompt);

// Leaving the app pauses the take, and the reader resumes it with the mic button, unless background listening is on and
// the mic is already live: neither platform lets a mic start from the background. On Android the permission prompt
// also reports "background"; the pause holds only if the app is still away when it applies.
const away = () => AppState.currentState === "background" && !(getSettings().background && reciteStore.get().status === "listening");
AppState.addEventListener("change", (s) => s === "background" && void pauseTake("background", away));

// Android keeps the mic alive behind the lock screen only from a foreground service, which the library runs while its
// recording notification is up. It goes up while a take holds a mic (so the permission is granted, and the app is in
// front when it starts), and its pause and resume buttons drive the take. iOS needs nothing: its audio background mode
// keeps an active recording going.
if (Platform.OS === "android") {
  let shown: boolean | undefined;
  const sync = () => {
    const { status } = reciteStore.get();
    const on = getSettings().background && (status === "listening" || status === "paused");
    const paused = status === "paused";
    if (on ? shown === paused : shown === undefined) return;
    shown = on ? paused : undefined;
    const t = strings();
    (on
      ? RecordingNotificationManager.show({ title: "Tilawa", contentText: paused ? t.notifPaused : t.notifListening, paused, pauseActionTitle: t.notifPause, resumeActionTitle: t.notifResume })
      : RecordingNotificationManager.hide()
    ).catch((e) => __DEV__ && console.warn("[tilawa] recording notification", e));
  };
  reciteStore.subscribe(sync);
  subscribeSettings(sync);
  RecordingNotificationManager.addEventListener("recordingNotificationPause", () => void pauseTake("interrupted"));
  RecordingNotificationManager.addEventListener("recordingNotificationResume", () => void resumeTake());
}

export const resumeRecitation = resumeTake;

export async function startRecitation(page: number, clip?: string) {
  const { checkingLevel, pronunciation, pronunciationGroups, sound, teacher, debug } = getSettings();
  try {
    await startTake({
      quran,
      page,
      contributor: contributor(),
      sound,
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      source: __DEV__ && clip ? (require("../recite/clip") as typeof import("../recite/clip")).clipSource(clip) : undefined,
      policy: sessionPolicyForLevel(checkingLevel, pronunciation, pronunciationGroups),
      teacher,
      debug,
      onConfirmed: (mistakeId) => {
        if (getSettings().share !== "yes" || !reportsAvailable) return;
        // Consent covers confirmed mistakes: pronunciation notes are shared only when the reader disputes one.
        const m = reciteStore.get().mistakes.get(mistakeId);
        if (!m || isPronunciation(m.errorClass)) return;
        cutReport("warning", consentFor(false), mistakeId)
          .then((clip) => Promise.all(clip.reports.map(submit)))
          .catch((err) => __DEV__ && console.warn("[tilawa] auto-share failed", err));
      },
    });
  } catch {
    // The take's error is in the state.
  }
}

/** Stops the take and records it. Resolves with the numbers for the summary sheet. */
export async function stopRecitation(): Promise<TakeSummary> {
  await stopTake();
  const s = reciteStore.get();
  const result = { ...summary(s, quran.pageOfG), hide: s.hide };
  record(s, result);
  return result;
}

function record(s: ReciteState, result: TakeSummary) {
  // Each stretch counts on the days it covers; pauses don't count.
  for (const [from, to] of recitedSpans(s, Date.now())) addTime("recite", to - from, to);
  markPages(result.pages, true);
  const last = Math.max(-1, ...s.said);
  if (last >= 0) setLastRead(quran.pageOfG(last));
  if (s.hide) recordMemorization(pageResults(s, quran.pageOfG));
  recordRecall(s);
}

/** The mistake history's key for a take: when it started. */
const takeAt = (s: ReciteState) => recitedSpans(s, 0)[0]?.[0];
let recorded: ReciteState["disputed"] | undefined;
function recordRecall(s: ReciteState) {
  recorded = s.disputed;
  saveRecall(takeAt(s), recall(s, endOfPassage));
}
// A mistake disputed after Stop (from the summary, or on the page) comes out of the history too.
reciteStore.subscribe(() => {
  const s = reciteStore.get();
  if (s.status !== "idle") recorded = undefined;
  else if (recorded && s.disputed !== recorded) recordRecall(s);
});

/** "That wasn't a mistake", said of one in the history. One from the last take comes off the page as well, with any other found at its word. */
export function disputeMiss(at: number, finding: number) {
  const s = reciteStore.get();
  const live = at === takeAt(s) ? [...s.mistakes.values()].filter((m) => m.g === finding && !s.disputed.has(m.id) && !isPronunciation(m.errorClass)) : [];
  for (const { id } of live) reciteStore.dispatch({ type: "dispute", id });
  if (!live.length) forgetMiss(at, finding);
}
