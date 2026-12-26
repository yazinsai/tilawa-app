/** Where PCM comes from: the microphone, or (dev only) a recorded clip pushed through the same path. */
import { AudioContext, AudioManager, AudioRecorder } from "react-native-audio-api";
import type { AudioBuffer } from "react-native-audio-api";
import { closeChime, openChime } from "./chime";
import type { PauseReason } from "./state";

export type PcmSink = (samples: Float32Array, sampleRate: number) => void;

/**
 * 16 kHz mono PCM. A source can be started again after a stop, and carries on where it left off. `onLost` fires
 * (possibly more than once) when audio stops arriving for a reason outside the app: the take pauses instead of showing
 * a live, dead mic.
 */
export interface AudioSource {
  /** Asks for the microphone permission (a system prompt the first time); rejects when it is refused. */
  permit?(): Promise<void>;
  /**
   * Starts the audio. Once `signal` aborts, the take stops waiting and calls stop() right away, possibly while a native
   * call of this start is still running: the start then takes no further step, and undoes whatever that call finishes.
   */
  start(sink: PcmSink, onLost?: (reason: PauseReason) => void, signal?: AbortSignal): Promise<void>;
  /** Releases everything a start took, even a start that failed or was aborted part-way. */
  stop(): Promise<void>;
}

/** The take's error when the microphone permission is off. */
export const MIC_DENIED = "Microphone access is off";

const RATE = 16_000;
/** No buffer for this long means the mic is gone (a route change that didn't recover, an interruption the OS never reported). */
const STALL_MS = 2_000;
/** Whether `p` settled within `ms`. */
export async function within(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((r) => (timer = setTimeout(() => r(false), ms)));
  try {
    return await Promise.race([p.then(() => true, () => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The app-wide audio session (iOS) and audio focus (Android) have one owner: the latest mic start, of any take. Only
 * the owner gives them back, and only once its own activation has landed, so a native call of an earlier take that
 * lands late can never turn off the next take's session (on iOS, turning it off also stops the recording). `settled`
 * is the owner's native calls still running: the next start waits for all of them, however long they take, and its
 * take shows starting meanwhile (a Stop ends that take at once, and its start goes no further). `mic` is on from a mic's
 * start to its stop: a recording that plays with the session to itself (`playAlone`) never plays then.
 */
const session = { owner: 0, settled: Promise.resolve() as Promise<unknown>, mic: false };
/** Ends the recording that `playAlone` is playing or about to play, if any. */
let hush = () => {};

/**
 * 16 kHz mono float PCM in 100 ms buffers. iOS: the record category in measurement mode (no voice processing or AGC),
 * on the built-in or wired mic. Android: the VOICE_RECOGNITION preset, on the input Android picks (the phone's mic or
 * a wired headset's; a Bluetooth headset stays on A2DP rather than drop to narrowband SCO). Android holds transient
 * exclusive audio focus only while the mic runs: other apps' audio pauses for the take and resumes after it.
 *
 * With `sound` or `playback` (Teacher mode, which beeps at a skip and plays the reader's attempt back at a wrong word),
 * the mic also runs the mistake sounds' context (see chime.ts). iOS's record category can't play, so with either the
 * session is playAndRecord instead, still in measurement mode (the input gets no voice processing either way), with the
 * speaker rather than the earpiece, or AirPods when connected. Android plays it on the media stream at media volume,
 * on its own output stream beside the recorder, under the focus the take already holds.
 */
export function microphone({ sound = false, playback = false } = {}): AudioSource {
  const recorder = new AudioRecorder({ androidInputPreset: "voiceRecognition" });
  let unwatch = () => {};
  /** The start whose callbacks may fire (its owner number); 0 once stopped, so a cancelled start's go quiet. */
  let armed = 0;
  /** That start's audio session activation, which the release waits for. */
  let activation: Promise<unknown> = Promise.resolve();
  const mic: AudioSource = {
    async permit() {
      if ((await AudioManager.requestRecordingPermissions()) !== "Granted") throw new Error(MIC_DENIED);
    },
    async start(sink, onLost, signal) {
      const go = () => {
        if (signal?.aborted) throw new Error("The microphone start was cancelled");
      };
      hush();
      await session.settled;
      go();
      const me = (armed = ++session.owner);
      session.mic = true;
      const live = () => armed === me;
      try {
        // iOS mutes haptics while recording unless the session allows them: a mistake alert is one.
        AudioManager.setSystemOptions({
          ios: sound || playback
            ? { category: "playAndRecord", mode: "measurement", options: ["defaultToSpeaker", "allowBluetoothA2DP"], allowHaptics: true }
            : { category: "record", mode: "measurement", options: [], allowHaptics: true },
        });
        // iOS ignores the focus type and observes session interruptions; Android requests that focus.
        AudioManager.observeAudioInterruptions("gainTransientExclusive");
        activation = AudioManager.setAudioSessionActivity(true);
        session.settled = activation.catch(() => {});
        await activation;
        go();
        // Before the recorder: on iOS a player's start restarts the engine the recorder shares. A player that fails to
        // start leaves the take without the sound, not failed.
        if (sound || playback) await openChime().catch((e) => __DEV__ && console.warn("[audio] mistake sound", e));
        go();
        let last = Date.now();
        recorder.onAudioReady({ sampleRate: RATE, bufferLength: RATE / 10, channelCount: 1 }, ({ buffer, numFrames }) => {
          if (!live()) return;
          last = Date.now();
          // Buffers of exact zeros still count as a live mic: a quiet room on an input with no noise floor (the
          // emulator, a gated digital mic) sounds the same as one Android's mic privacy toggle silences.
          sink(buffer.getChannelData(0).slice(0, numFrames), buffer.sampleRate);
        });
        const started = await recorder.start();
        go();
        if (started.status === "error") throw new Error(started.message);
        if (__DEV__) console.log("[audio] mic on");
        if (!onLost) return;
        recorder.onError(() => live() && onLost("interrupted"));
        // A call, Siri or another app's non-mixable audio takes the session (on Android: our audio focus).
        const sub = AudioManager.addSystemEventListener("interruption", (e) => {
          if (__DEV__) console.log(`[audio] interruption ${e.type}`);
          if (e.type === "began" && live()) onLost("interrupted");
        });
        // Dev only: a route change (headphones, AirPods) should keep audio flowing; the watchdog catches it if not.
        const route = AudioManager.addSystemEventListener("routeChange", (e) => __DEV__ && console.log(`[audio] route change ${e.reason}`));
        const timer = setInterval(() => live() && Date.now() - last > STALL_MS && onLost("interrupted"), 500);
        unwatch = () => {
          sub.remove();
          route.remove();
          clearInterval(timer);
        };
      } catch (e) {
        // Aborted: the take has released the mic already, and a recorder start may have landed since. Undo it, unless
        // a newer start of this mic has the recorder. The session is stop()'s to give back.
        if (signal?.aborted && (armed === 0 || armed === me)) await recorder.stop().catch(() => {});
        throw e;
      }
    },
    /**
     * Releases everything start() took, even after a start that failed or was aborted part-way. Its callbacks go quiet
     * at once; the session goes back once this start's activation has landed, unless a newer start owns it by then.
     * No synchronous native call runs before the recorder's stop has landed: a recorder start still pending holds the
     * recorder's lock, and a synchronous call that takes it would freeze the JS thread until that start lands. A stop
     * with no owner (a start cancelled before it took the mic, or a second stop) has nothing to release and queues
     * nothing, so no stale cleanup can later run against a newer start.
     */
    async stop() {
      const me = armed;
      if (!me) return;
      armed = 0;
      if (session.owner === me) session.mic = false;
      const watchers = unwatch;
      unwatch = () => {};
      const released = (async () => {
        // The recorder's lane runs this stop after any start still pending.
        await Promise.allSettled([recorder.stop(), activation]);
        watchers();
        // A newer start of this mic owns the callbacks once it has begun.
        if (!armed) {
          recorder.clearOnAudioReady();
          recorder.clearOnError();
        }
        if (!me || session.owner !== me) return;
        if (sound || playback) await closeChime().catch(() => {});
        // Release focus whenever the mic stops (stop or pause), so an idle mic never holds other apps' audio.
        AudioManager.observeAudioInterruptions(false);
        await AudioManager.setAudioSessionActivity(false);
        if (__DEV__) console.log("[audio] mic off: recorder, audio focus and watchers released");
      })();
      if (me && session.owner === me) session.settled = released.catch(() => {});
      return released;
    },
  };
  return mic;
}

/** Plays 16 kHz mono PCM once. Resolves when it has played, or a second past its length if the end is never reported. */
export async function play(pcm: Float32Array): Promise<void> {
  if (!pcm.length) return;
  const ctx = new AudioContext({ sampleRate: RATE });
  try {
    const buffer = ctx.createBuffer(1, pcm.length, RATE);
    buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const ended = new Promise<void>((resolve) => (source.onended = () => resolve()));
    source.start();
    await within(ended, (pcm.length / RATE) * 1000 + 1000);
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** Seconds `from` to `to` of a decoded recording. */
export type Part = { buffer: AudioBuffer; from: number; to: number };

/** A cut mid-recitation fades in and out this long, so it doesn't click. */
const FADE_S = 0.02;

/** Plays a part of a recording in the audio session as it is. Resolves when it has played, or once `signal` aborts. */
export async function playPart({ buffer, from, to }: Part, signal: AbortSignal): Promise<void> {
  if (signal.aborted || to <= from) return;
  const ctx = new AudioContext({ sampleRate: buffer.sampleRate });
  let done = () => {};
  const ended = new Promise<void>((resolve) => (done = resolve));
  signal.addEventListener("abort", done);
  try {
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    source.buffer = buffer;
    source.connect(volume).connect(ctx.destination);
    source.onended = done;
    const at = ctx.currentTime;
    const end = at + to - from;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(1, at + FADE_S);
    volume.gain.setValueAtTime(1, end - FADE_S);
    volume.gain.linearRampToValueAtTime(0, end);
    source.start(at, from, to - from);
    await within(ended, (to - from) * 1000 + 1000);
  } finally {
    signal.removeEventListener("abort", done);
    await ctx.close().catch(() => {});
  }
}

/**
 * Plays a part of a recording with the mic off, in an audio session of its own: out loud whatever the last take left
 * the session as, with other apps' audio paused meanwhile. It waits for the last mic's release, refuses to play while a
 * mic is on, and a mic that starts ends it first, so no mic of the app ever hears it.
 */
export async function playAlone(part: Part, signal: AbortSignal): Promise<void> {
  const ctl = new AbortController();
  const cut = () => ctl.abort();
  hush();
  hush = cut;
  signal.addEventListener("abort", cut);
  if (signal.aborted) cut();
  try {
    await session.settled;
    if (ctl.signal.aborted) return;
    if (session.mic) throw new Error("The microphone is on");
    session.owner++;
    const played = (async () => {
      const sub = AudioManager.addSystemEventListener("interruption", (e) => e.type === "began" && cut());
      try {
        AudioManager.setSystemOptions({ ios: { category: "playback", mode: "spokenAudio", options: [] } });
        AudioManager.observeAudioInterruptions("gainTransient");
        await AudioManager.setAudioSessionActivity(true);
        await playPart(part, ctl.signal);
      } finally {
        sub?.remove();
        AudioManager.observeAudioInterruptions(false);
        await AudioManager.setAudioSessionActivity(false);
      }
    })();
    session.settled = played.catch(() => {});
    await played;
  } finally {
    signal.removeEventListener("abort", cut);
  }
}
