/**
 * The mistake sounds: a soft falling blip (Settings, "Sound on a mistake"), and Teacher mode's beep beep at a skip, with
 * the mic's audio turned to silence for the take while one plays, so the engine never hears it as recitation. Silence
 * rather than dropped buffers: the session clock and the tape count samples, so every buffer still arrives, at its full
 * length, and a handover or a report cut from the tape lines up with the take as before. The tape keeps what the engine
 * heard.
 *
 * The sounds' context is opened by a mic started with the sound on or in Teacher mode, before it records, and runs until
 * that mic stops. On iOS the player and the recorder share one audio engine, and starting a player restarts it: a
 * context started per sound would cut a gap into the mic's audio every time.
 */
import { AudioContext } from "react-native-audio-api";

const TONE_MS = 150;
const BEEP_MS = 90;
const BEEP_GAP_MS = 70;
/** After a sound ends, how long the mic's audio stays silence: the output's latency, the room's echo, and a buffer in flight. */
export const TAIL_MS = 300;
/** How long after a chime the mic's audio is silence. */
export const QUIET_MS = TONE_MS + TAIL_MS;
/** How long after a beep beep the mic's audio is silence. */
export const BEEP_QUIET_MS = 2 * BEEP_MS + BEEP_GAP_MS + TAIL_MS;

let ctx: AudioContext | null = null;
/** Epoch ms before which the mic's audio reaches the take as silence. */
let quietUntil = 0;

/** Starts the sounds' context; a second call keeps the running one. */
export async function openChime() {
  ctx ??= new AudioContext({ latencyHint: "balanced" });
  await ctx.resume();
}

export async function closeChime() {
  const c = ctx;
  ctx = null;
  quietUntil = 0;
  await c?.close();
}

/** One tone from `at` (context seconds), `ms` long, sliding from `hz` to `toHz`. */
function tone(c: AudioContext, at: number, ms: number, hz: number, toHz = hz) {
  const end = at + ms / 1000;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.frequency.setValueAtTime(hz, at);
  osc.frequency.exponentialRampToValueAtTime(toHz, end);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.3, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(end);
}

/** Plays the soft blip, if a mic opened the context, and silences the mic for `QUIET_MS`. */
export function chime(now = Date.now()) {
  if (ctx?.state !== "running") return;
  tone(ctx, ctx.currentTime, TONE_MS, 660, 330);
  quietUntil = now + QUIET_MS;
}

/** Plays two short beeps, if a mic opened the context, and silences the mic for `BEEP_QUIET_MS`. */
export function beep(now = Date.now()) {
  if (ctx?.state !== "running") return;
  const t = ctx.currentTime;
  tone(ctx, t, BEEP_MS, 880);
  tone(ctx, t + (BEEP_MS + BEEP_GAP_MS) / 1000, BEEP_MS, 880);
  quietUntil = now + BEEP_QUIET_MS;
}

/** The mic's buffer as the take should hear it: silence of the same length while a sound may still be in the room. */
export const muffle = (pcm: Float32Array, now = Date.now()) => (now < quietUntil ? new Float32Array(pcm.length) : pcm);
