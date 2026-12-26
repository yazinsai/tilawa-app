/**
 * A qari and a take together, with the app's own microphone, take and glue (src/reader/session.ts) over the native
 * double: only the engine and the server are stand-ins. What the session was pushed is what the mic let through.
 */
import type { CheckerEvent } from "@tilawa/core";
import { AppState } from "react-native";
import { fs } from "../../../__mocks__/expo-file-system";
import { native } from "../../../__mocks__/react-native-audio-api";
import { startRecitation, stopRecitation } from "../../reader/session";
import { microphone, playAlone } from "../../recite/audio";
import type { Part } from "../../recite/audio";
import { TAIL_MS } from "../../recite/chime";
import { loadEngine } from "../../recite/engine";
import { reciteStore } from "../../recite/store";
import { setSettings } from "../../ui/settings";
import { KEEP_MS } from "../files";
import { getHearing, hearWord, stopHearing } from "../index";

jest.mock("expo-haptics", () => ({ notificationAsync: async () => {}, NotificationFeedbackType: { Error: "error" } }));
jest.mock("expo-keep-awake", () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: () => {} }));
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove() {} }) }));
jest.mock("../../recite/engine", () => ({ loadEngine: jest.fn(), MODEL_LABEL: "lite" }));

const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every buffer the live session was given. */
let pushed: Float32Array[];
let sessionId: string;
/** The server's timings for 1:1, and whether it can be reached. */
let segments: number[][];
let online: boolean;
const asked = jest.fn();

const session = () => ({
  id: (sessionId = `s${Math.random()}`),
  mode: "memorization",
  state: "active",
  passage: null,
  policy: {},
  subscribe: () => () => {},
  async pushAudio(pcm: Float32Array) {
    pushed.push(pcm);
    return [];
  },
  async end() {
    this.state = "ended";
    return [];
  },
  dispose() {
    this.state = "disposed";
  },
});

beforeEach(() => {
  Object.assign(native, { active: false, focus: false, recording: null, hold: false, held: [], frozen: false, player: null, tones: 0, category: undefined, parts: [], finish: null, decoded: 10, sounds: 10 });
  fs.reset();
  pushed = [];
  online = true;
  segments = [[0, 1, 0, 500], [1, 2, 1000, 1500], [2, 3, 2000, 2500], [3, 4, 3000, 3500]];
  asked.mockClear();
  globalThis.fetch = (async (url: string) => {
    asked(url);
    if (!online) throw new TypeError("Network request failed");
    return url.endsWith(".mp3")
      ? { ok: true, arrayBuffer: async () => new Uint8Array(8).buffer }
      : { ok: true, json: async () => ({ audio_files: [{ url: "a.mp3", segments }] }) };
  }) as unknown as typeof fetch;
  jest.mocked(loadEngine).mockResolvedValue({ startMemorization: session, startFreeRecitation: session } as never);
  setSettings({ contributor: "test", teacher: false, teacherQari: false, qari: 6 });
});
afterEach(async () => {
  stopHearing();
  await settle();
  await stopRecitation();
  await settle();
});

const status = () => reciteStore.get().status;
const listen = async () => {
  await startRecitation(1);
  expect(status()).toBe("listening");
};
/** A mistake at word 2 of Al-Fātiḥah, confirmed by the live session. */
const mistake = (errorClass: CheckerEvent["errorClass"] = "wrong_word") =>
  reciteStore.dispatch({ type: "checker", sessionId, g: 1, event: { type: "checker", v: 1, id: "1", timeMs: 0, state: "confirmed", errorClass, location: { surah: 1, ayah: 1, word: 2 }, confidence: 1 } });

test("a word plays alone, with a little room around it, and only then is anything asked of the server", async () => {
  expect(asked).not.toHaveBeenCalled();
  void hearWord(1);
  expect(getHearing()).toEqual({ status: "loading", g: 1 });
  await settle();
  expect(getHearing()).toEqual({ status: "playing", g: 1, alone: true });
  expect(native).toMatchObject({ category: "playback", active: true, focus: true });
  const [[from, length]] = native.parts;
  expect([from, from + length]).toEqual([expect.closeTo(0.92), expect.closeTo(1.62)]);
  native.finish!();
  await settle();
  expect(getHearing()).toEqual({ status: "idle" });
  // Other apps get their audio back.
  expect(native).toMatchObject({ active: false, focus: false, player: null });
});

test("an āyah whose timings don't fit the app's words, or its recording, plays whole", async () => {
  segments = segments.slice(0, 3);
  void hearWord(1);
  await settle();
  expect(getHearing()).toMatchObject({ status: "playing", alone: false });
  expect(native.parts).toEqual([[0, 10]]);
  stopHearing();
  await settle();

  setSettings({ qari: 7 });
  segments = [[0, 1, 0, 500], [1, 2, 1000, 1500], [2, 3, 2000, 2500], [3, 4, 9000, 14_000]];
  void hearWord(3);
  await settle();
  expect(native.parts.at(-1)).toEqual([0, 10]);
});

test("an āyah's last word plays until the qari falls silent, past a timing that ends too soon", async () => {
  native.sounds = 4;
  void hearWord(3);
  await settle();
  expect(getHearing()).toMatchObject({ status: "playing", alone: true });
  const [[from, length]] = native.parts;
  expect([from, from + length]).toEqual([expect.closeTo(2.92), expect.closeTo(4.12, 1)]);
  stopHearing();
  await settle();
  // Silent before the timing ends: the timing holds.
  native.sounds = 3.2;
  void hearWord(3);
  await settle();
  expect(native.parts[1][0] + native.parts[1][1]).toBeCloseTo(3.62);
});

test("leaving the app ends the word, and coming back lets go of week-old recordings", async () => {
  const change = (state: "background" | "active") => jest.mocked(AppState.addEventListener).mock.calls.forEach(([type, l]) => type === "change" && l(state));
  void hearWord(1);
  await settle();
  change("background");
  await settle();
  expect(getHearing()).toEqual({ status: "idle" });
  expect(fs.files.size).toBe(2);
  const now = jest.spyOn(Date, "now").mockReturnValue(Date.now() + KEEP_MS);
  change("active");
  now.mockRestore();
  expect(fs.files.size).toBe(0);
});

test("while a word plays from a sheet the take's mic is off, and the take carries on after", async () => {
  await listen();
  const mic = native.recording!;
  mic.feed();
  expect(pushed).toHaveLength(1);
  void hearWord(1);
  await settle();
  expect(getHearing()).toMatchObject({ status: "playing" });
  expect(native.recording).toBeNull();
  expect(reciteStore.get()).toMatchObject({ status: "paused", paused: "qari" });
  mic.feed();
  expect(pushed).toHaveLength(1);
  native.finish!();
  await settle();
  expect(status()).toBe("listening");
  expect(native).toMatchObject({ category: "record", player: null });
  native.recording!.feed();
  expect(pushed).toHaveLength(2);
});

test("a take stopped or paused for another reason while a word plays isn't started again", async () => {
  await listen();
  void hearWord(1);
  await settle();
  reciteStore.dispatch({ type: "pause", reason: "background", at: 0 });
  stopHearing();
  await settle();
  expect(reciteStore.get()).toMatchObject({ status: "paused", paused: "background" });
  expect(native.recording).toBeNull();
});

test("with no network the reader is told, and a take that was listening never stops", async () => {
  await listen();
  online = false;
  await hearWord(1);
  expect(getHearing()).toEqual({ status: "offline", g: 1 });
  expect(status()).toBe("listening");
  native.recording!.feed();
  expect(pushed).toHaveLength(1);
  // A recording that can't be played is another matter, and isn't kept.
  online = true;
  native.decoded = null;
  await hearWord(1);
  expect(getHearing()).toEqual({ status: "failed", g: 1 });
  expect(fs.files.size).toBe(0);
});

test("a mic that starts ends the word still playing, before it records", async () => {
  void hearWord(1);
  await settle();
  expect(native.finish).not.toBeNull();
  const started = startRecitation(1);
  await settle();
  // At once: it doesn't wait for the word to run out.
  expect(status()).toBe("listening");
  await started;
  expect(native).toMatchObject({ category: "record", finish: null });
  expect(getHearing()).toEqual({ status: "idle" });
  native.recording!.feed();
  expect(pushed).toHaveLength(1);
});

test("nothing plays with the audio session to itself while a mic is on", async () => {
  const mic = microphone();
  await mic.start(() => {});
  const part = { buffer: { sampleRate: 22_050 }, from: 0, to: 1 } as Part;
  await expect(playAlone(part, new AbortController().signal)).rejects.toThrow("The microphone is on");
  expect(native.parts).toEqual([]);
  await mic.stop();
});

describe("Teacher mode", () => {
  test("off by default: the retry follows the reader's attempt, and nothing is asked of the server", async () => {
    setSettings({ teacher: true });
    await listen();
    mistake();
    await settle();
    expect(reciteStore.get().hold?.phase).toBe("listen");
    expect(asked).not.toHaveBeenCalled();
  });

  test("the session hears nothing from the attempt to the end of the qari's word and its echo", async () => {
    setSettings({ teacher: true, teacherQari: true });
    await listen();
    mistake();
    native.recording!.feed();
    await settle();
    expect(getHearing()).toMatchObject({ status: "playing", g: 1 });
    expect(status()).toBe("listening"); // the mic stays up: a restart would cut into the retry
    expect(native.category).toBe("playAndRecord");
    native.recording!.feed();
    native.finish!();
    await settle();
    native.recording!.feed(); // the room's echo
    expect(reciteStore.get().hold?.phase).toBe("play");
    expect(pushed).toEqual([]);
    await wait(TAIL_MS + 50);
    expect(reciteStore.get().hold?.phase).toBe("listen");
    native.recording!.feed();
    expect(pushed).toHaveLength(1);
  });

  test("Skip ends the qari's word", async () => {
    setSettings({ teacher: true, teacherQari: true });
    await listen();
    mistake();
    await settle();
    expect(native.finish).not.toBeNull();
    reciteStore.dispatch({ type: "skip" });
    await settle();
    expect(native.finish).toBeNull();
    expect(getHearing()).toEqual({ status: "idle" });
    await wait(TAIL_MS + 50);
    native.recording!.feed();
    expect(pushed).toHaveLength(1);
  });

  test("an added word has no word to say, and without network the retry isn't held up", async () => {
    setSettings({ teacher: true, teacherQari: true });
    await listen();
    mistake("added_word");
    await settle();
    expect(asked).not.toHaveBeenCalled();
    reciteStore.dispatch({ type: "skip" });
    await stopRecitation();
    online = false;
    await listen();
    mistake();
    await settle();
    await wait(TAIL_MS + 50);
    expect(reciteStore.get().hold?.phase).toBe("listen");
    expect(getHearing()).toEqual({ status: "offline", g: 1 });
  });
});
