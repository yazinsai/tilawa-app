/**
 * Hearing a qari say a word. One plays at a time, and never into a live take: the take's mic is off while a word plays
 * from a sheet (`hearWord` pauses the take, and carries it on after), and in Teacher mode, where the mic stays up, the
 * take drops its audio meanwhile (`hearInHold`, inside `playAttempt`). The other way round, a mic that starts ends a word
 * still playing (`playAlone`).
 */
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { decodeAudioData } from "react-native-audio-api";
import { quran } from "../quran/data";
import { playAlone, playPart } from "../recite/audio";
import type { Part } from "../recite/audio";
import { reciteStore } from "../recite/store";
import { getSettings } from "../ui/settings";
import { ayahAudio, forget, tidy, Unreachable } from "./files";
import { reciterOf } from "./reciters";
import { soundEnd, spanOf } from "./timing";

/** Recordings decode at this rate: a full voice, and the longest āyah (2:282, over five minutes) in about 60 MB. */
const RATE = 22_050;
/** Room around a word, seconds: its timing is close, not exact. */
const BEFORE_S = 0.08;
const AFTER_S = 0.12;
/** A timing may run this far past the recording's end before it counts as another recording's. */
const SLACK_S = 0.25;
/** How long a download may take: from a sheet, and while Teacher mode holds the reader. */
const WAIT_MS = 20_000;
const HOLD_WAIT_MS = 5_000;

/** The word being fetched or played, or the last one that couldn't be. `alone`: only that word plays. */
export type Hearing = { status: "idle" } | { status: "loading" | "offline" | "failed"; g: number } | { status: "playing"; g: number; alone: boolean };

/**
 * How a live take gives way to a word played from a sheet. The take's glue (src/reader/session.ts) hands it over, so the
 * sheets that import this module don't load the engine. Without it nothing plays into a take: `playAlone` refuses.
 */
type Take = { pause: () => Promise<void>; resume: () => Promise<void> };
let take: Take = { pause: async () => {}, resume: async () => {} };
export const connectTake = (t: Take) => void (take = t);

let hearing: Hearing = { status: "idle" };
let running: AbortController | null = null;
const listeners = new Set<() => void>();
const publish = (h: Hearing) => {
  hearing = h;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const getHearing = () => hearing;
export const useHearing = () => useSyncExternalStore(subscribe, getHearing);

/** Ends the word being fetched or played. */
export function stopHearing() {
  running?.abort();
}
// Nothing plays on once the reader has left the app. Back in it, recordings that turned a week old meanwhile go.
AppState.addEventListener("change", (s) => {
  if (s === "background") stopHearing();
  else if (s === "active") tidy();
});

/** The part of its āyah's recording that says word `g`, or all of it when the word can't be placed. */
async function partOf(g: number, signal: AbortSignal, waitMs: number): Promise<{ part: Part; alone: boolean }> {
  const { s, a, g0, words } = quran.ayahOfG(g);
  const reciter = reciterOf(getSettings().qari);
  const audio = await ayahAudio(reciter, s, a, signal, waitMs);
  const buffer = await decodeAudioData(audio.file.uri, RATE).catch((e) => {
    forget(audio);
    throw e;
  });
  const end = buffer.duration;
  const span = spanOf(audio.entries, words.length, g - g0 + 1);
  const fits = !!span && span.to <= end + SLACK_S;
  const part: Part = { buffer, from: 0, to: end };
  if (fits) {
    // The āyah's last word plays until the qari falls silent: its timing often ends too soon.
    const last = span.to * 1000 >= audio.entries[audio.entries.length - 1][3];
    const to = last ? Math.max(span.to, soundEnd(buffer.getChannelData(0), buffer.sampleRate, span.from)) : span.to;
    part.from = Math.max(0, span.from - BEFORE_S);
    part.to = Math.min(end, to + AFTER_S);
  }
  const alone = fits && span.alone;
  if (__DEV__)
    console.log(`[qari] ${s}:${a}:${g - g0 + 1} by ${reciter.en}, ${audio.cached ? "from the phone" : "downloaded"}: ${part.from.toFixed(2)}–${part.to.toFixed(2)} of ${end.toFixed(2)} s${alone ? "" : ", not the word alone"}`);
  return { part, alone };
}

async function hear(g: number, waitMs: number, play: (part: Part, signal: AbortSignal) => Promise<void>): Promise<void> {
  stopHearing();
  const me = (running = new AbortController());
  let after: Hearing = { status: "idle" };
  publish({ status: "loading", g });
  try {
    const { part, alone } = await partOf(g, me.signal, waitMs);
    if (me.signal.aborted) return;
    publish({ status: "playing", g, alone });
    await play(part, me.signal);
  } catch (e) {
    if (__DEV__ && !me.signal.aborted) console.warn("[qari]", e);
    if (!me.signal.aborted) after = { status: e instanceof Unreachable ? "offline" : "failed", g };
  } finally {
    // A newer word has the state by now.
    if (running === me) {
      running = null;
      publish(after);
    }
  }
}

/** Plays word `g` from a sheet. A take that is listening pauses for as long as it plays, so the mic is off. */
export async function hearWord(g: number): Promise<void> {
  let paused = false;
  try {
    await hear(g, WAIT_MS, async (part, signal) => {
      const { status } = reciteStore.get();
      if (status === "listening" || status === "loading") {
        paused = true;
        await take.pause();
      }
      await playAlone(part, signal);
    });
  } finally {
    // Not if the take was stopped, or paused for another reason, meanwhile.
    const s = reciteStore.get();
    if (paused && s.status === "paused" && s.paused === "qari") await take.resume();
  }
}

/** Teacher mode: plays the held word `g` after the reader's attempt, until the hold on mistake `id` ends (Skip, Stop). */
export async function hearInHold(id: string, g: number): Promise<void> {
  const held = () => reciteStore.get().status === "listening" && reciteStore.get().hold?.id === id;
  if (!held()) return;
  const heard = hear(g, HOLD_WAIT_MS, playPart);
  // This word only: another may be playing from a sheet by the time the hold ends.
  const mine = running;
  const off = reciteStore.subscribe(() => void (held() || mine?.abort()));
  try {
    await heard;
  } finally {
    off();
  }
}
