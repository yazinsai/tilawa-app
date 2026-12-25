/* eslint-disable @typescript-eslint/no-require-imports -- each test re-requires the take module after jest.resetModules() */
import type { CapabilityEvent, EngineEvent, PositionEvent, WordRef } from "@tilawa/core";
import { getEventListeners } from "node:events";
import type { AudioSource, PcmSink } from "../audio";
import type { PauseReason, ReciteState } from "../state";

jest.mock("../engine", () => ({ loadEngine: jest.fn() }));

type Take = typeof import("../take");
type Store = typeof import("../store")["reciteStore"];
type Quran = typeof import("../../quran/data")["quran"];
type Native = typeof import("../../../__mocks__/react-native-audio-api")["native"];

const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

/** A microphone whose permission prompt and startup (audio session, recorder) finish when the test says. `running` is
 * the recorder, audio focus and watchers together: on once a start completes, off after stop(). Like a real source,
 * a start that completes after its abort leaves the mic off. */
class FakeSource implements AudioSource {
  running = false;
  stops = 0;
  starts: ReturnType<typeof deferred>[] = [];
  signals: (AbortSignal | undefined)[] = [];
  /** What each start was handed, even one that never completed. */
  handed: { sink: PcmSink; onLost?: (r: PauseReason) => void }[] = [];
  /** The permission prompt: answered at once unless a test holds it. */
  permission: Promise<void> = Promise.resolve();
  sink: PcmSink | null = null;
  lost?: (r: PauseReason) => void;
  permit() {
    return this.permission;
  }
  start(sink: PcmSink, onLost?: (r: PauseReason) => void, signal?: AbortSignal) {
    const d = deferred();
    this.starts.push(d);
    this.signals.push(signal);
    this.handed.push({ sink, onLost });
    return d.promise.then(() => {
      if (signal?.aborted) return;
      this.running = true;
      this.sink = sink;
      this.lost = onLost;
    });
  }
  async stop() {
    this.stops++;
    this.running = false;
  }
  /** `ms` of audio, in 100 ms buffers, through the same sink the mic uses. */
  feed(ms: number) {
    for (let t = 0; t < ms; t += 100) if (this.running) this.sink?.(new Float32Array(1600).fill(0.25), 16000);
  }
}

const caps = { type: "capabilities", v: 1, modelVersion: "lite@1-int8", referenceVersion: "ref-v2", sdkVersion: "test" } as unknown as CapabilityEvent;

class FakeSession {
  id = crypto.randomUUID();
  state: "active" | "ending" | "ended" | "disposed" = "active";
  startedAt: string | null = null;
  vad = false;
  policy = {};
  capabilities = caps;
  pushed: Float32Array[] = [];
  final: EngineEvent[] = [];
  fail: Error | null = null;
  /** Holds each push's inference until it resolves. */
  gate: Promise<void> = Promise.resolve();
  private ms = 0;
  private listeners = new Set<(e: EngineEvent) => void>();
  private taps = new Set<(pcm: Float32Array, startMs: number) => void>();
  constructor(
    readonly mode: "memorization" | "free",
    readonly passage: { surah: number; fromAyah: number; toAyah: number } | null,
  ) {}
  now = () => this.ms;
  subscribe(l: (e: EngineEvent) => void) {
    this.listeners.add(l);
    l(this.capabilities);
    return () => void this.listeners.delete(l);
  }
  emit(e: EngineEvent) {
    for (const l of [...this.listeners]) l(e);
  }
  async pushAudio(pcm: Float32Array) {
    if (this.state !== "active") throw Object.assign(new Error("ended"), { name: "SessionEndedError" });
    this.startedAt ??= new Date(0).toISOString();
    this.pushed.push(pcm);
    for (const t of this.taps) t(pcm, this.ms);
    this.ms += pcm.length / 16;
    await this.gate;
    if (this.fail) {
      this.state = "ended";
      throw this.fail;
    }
    return [];
  }
  /** Like the SDK: drains what's queued, so its last events arrive after end() is called. */
  async end() {
    this.state = "ending";
    await Promise.resolve();
    for (const e of this.final) this.emit(e);
    this.state = "ended";
    return this.final;
  }
  onAudio(tap: (pcm: Float32Array, startMs: number) => void) {
    this.taps.add(tap);
    return () => void this.taps.delete(tap);
  }
  onEnded = () => () => {};
  idle = async () => {};
  dispose() {
    this.state = "disposed";
  }
}

let take: Take;
let store: Store;
let quran: Quran;
let sessions: FakeSession[];
let source: FakeSource;
/** Every published status, with whether the mic was on at that moment. */
let published: [ReciteState["status"], boolean][];
let loadEngine: jest.Mock;

beforeEach(() => {
  jest.resetModules();
  sessions = [];
  const engine = {
    startMemorization: (p: { surah: number; fromAyah: number; toAyah: number }, policy?: object) => {
      const s = new FakeSession("memorization", p);
      s.policy = policy ?? {};
      sessions.push(s);
      return s;
    },
    startFreeRecitation: (policy?: object) => {
      const s = new FakeSession("free", null);
      s.policy = policy ?? {};
      sessions.push(s);
      return s;
    },
  };
  loadEngine = (require("../engine") as { loadEngine: jest.Mock }).loadEngine;
  loadEngine.mockResolvedValue(engine);
  take = require("../take") as Take;
  store = (require("../store") as typeof import("../store")).reciteStore;
  quran = (require("../../quran/data") as typeof import("../../quran/data")).quran;
  source = new FakeSource();
  published = [];
  store.subscribe(() => {
    const s = store.get().status;
    if (published.at(-1)?.[0] !== s) published.push([s, source.running]);
  });
});

const word = (surah: number, ayah: number, w: number): WordRef => ({ surah, ayah, word: w });
const locked = (ref: WordRef, timeMs: number): PositionEvent => ({
  type: "position",
  v: 1,
  timeMs,
  referenceVersion: "ref-v2",
  expected: ref,
  observed: [{ word: ref, span: { start: ref, end: ref }, confidence: 0.9, cost: 0, per: 0 }],
  state: "locked",
});

/** Starts a take on page 1 and waits until the mic is starting (the engine has loaded). */
async function starting() {
  const started = take.startTake({ quran, page: 1, source }).catch(() => {});
  await settle();
  expect(source.starts).toHaveLength(1);
  // Wrapped: an async function's returned promise would be awaited by its caller.
  return { started };
}

async function listening() {
  const { started } = await starting();
  source.starts[0].resolve();
  await started;
  expect(store.get().status).toBe("listening");
}

describe("the take's lifecycle", () => {
  test("Stop while the mic is starting: the mic never comes on, and it is off before the take shows idle", async () => {
    const { started } = await starting();
    const stopped = take.stopTake();
    source.starts[0].resolve(); // the permission prompt / audio session finishes after the Stop
    await stopped;
    await started;
    await settle();
    expect(source.running).toBe(false);
    expect(store.get().status).toBe("idle");
    expect(published.find(([s]) => s === "idle")).toEqual(["idle", false]);
  });

  test("Leaving the app while the mic is starting pauses the take with the mic off", async () => {
    const { started } = await starting();
    const paused = take.pauseTake("background");
    source.starts[0].resolve();
    await paused;
    await started;
    await settle();
    expect(source.running).toBe(false);
    expect(store.get()).toMatchObject({ status: "paused", paused: "background" });
    // And the reader can carry on.
    const resumed = take.resumeTake();
    await settle();
    source.starts[1].resolve();
    await resumed;
    expect(store.get().status).toBe("listening");
    expect(source.running).toBe(true);
  });

  test("A background that is over once the permission prompt is answered (Android reports the prompt so) doesn't pause", async () => {
    let background = true;
    const prompt = deferred();
    source.permission = prompt.promise;
    const started = take.startTake({ quran, page: 1, source });
    await settle();
    const paused = take.pauseTake("background", () => background);
    background = false; // the reader answered the prompt; the app is in front again
    prompt.resolve();
    await settle();
    source.starts[0].resolve();
    await Promise.all([started, paused]);
    await settle();
    expect(store.get().status).toBe("listening");
    expect(source.running).toBe(true);
  });

  test("An inference failure turns the mic off before the error shows", async () => {
    await listening();
    sessions[0].fail = new Error("ORT failed");
    source.feed(100);
    await settle();
    expect(source.running).toBe(false);
    expect(store.get()).toMatchObject({ status: "error", error: "ORT failed" });
    expect(published.find(([s]) => s === "error")).toEqual(["error", false]);
  });

  test("A pause that comes while the permission prompt is up keeps the mic off once the prompt is answered", async () => {
    const prompt = deferred();
    source.permission = prompt.promise;
    const started = take.startTake({ quran, page: 1, source });
    await settle();
    const paused = take.pauseTake("background");
    prompt.resolve();
    await Promise.all([started, paused]);
    expect(source.starts).toHaveLength(0);
    expect(store.get()).toMatchObject({ status: "paused", paused: "background" });
  }, 2000);

  test("A cancelled mic start's callbacks stay quiet once the take has resumed", async () => {
    const { started } = await starting();
    await take.pauseTake("background"); // the start is cancelled and never settles
    await started;
    const resumed = take.resumeTake();
    await settle();
    source.starts[1].resolve();
    await resumed;
    const cancelled = source.handed[0];
    cancelled.onLost?.("interrupted");
    cancelled.sink(new Float32Array(1600).fill(0.25), 16_000);
    await settle();
    expect(store.get().status).toBe("listening");
    expect(sessions[0].pushed).toHaveLength(0);
  });

  test("Stop while a resume is starting the mic: the mic stays off", async () => {
    await listening();
    await take.pauseTake("interrupted");
    const resumed = take.resumeTake();
    await settle();
    const stopped = take.stopTake();
    source.starts[1].resolve();
    await Promise.all([resumed, stopped]);
    await settle();
    expect(source.running).toBe(false);
    expect(store.get().status).toBe("idle");
  });
});

describe("a mic start that never settles", () => {
  test("Stop releases the mic at once and ends the take", async () => {
    await starting();
    await take.stopTake(); // the start is never resolved
    expect(source.signals[0]?.aborted).toBe(true);
    expect(getEventListeners(source.signals[0]!, "abort")).toHaveLength(0);
    expect(source.stops).toBe(1);
    expect(store.get().status).toBe("idle");
  }, 2000);

  test("Leaving the app pauses the take with the mic released", async () => {
    await starting();
    await take.pauseTake("background");
    expect(source.signals[0]?.aborted).toBe(true);
    expect(source.stops).toBe(1);
    expect(store.get()).toMatchObject({ status: "paused", paused: "background" });
  }, 2000);

  test("Stop doesn't wait more than 5 s for the session to drain", async () => {
    await listening();
    sessions[0].end = () => new Promise<EngineEvent[]>(() => {}); // a stalled inference
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
      const stopped = take.stopTake();
      await jest.advanceTimersByTimeAsync(5_000);
      await stopped;
    } finally {
      jest.useRealTimers();
    }
    expect(source.running).toBe(false);
    expect(store.get().status).toBe("idle");
    expect(sessions[0].state).toBe("disposed");
  }, 2000);
});

describe("the app-wide audio session", () => {
  test("Stop while the recorder's native start stalls: Stop shows idle without a native call that waits on that start", async () => {
    const native = (require("react-native-audio-api") as { native: Native }).native;
    native.hold = true;
    const started = take.startTake({ quran, page: 1 }).catch(() => {});
    await settle();
    native.land(); // the audio session activates; the recorder start then stalls
    await settle();
    expect(native.held).toHaveLength(1);

    await take.stopTake();
    await started;
    expect(store.get().status).toBe("idle");
    expect(native.frozen).toBe(false);

    native.hold = false;
    native.land(); // the recorder start lands at last
    await settle();
    expect(native).toMatchObject({ active: false, focus: false, recording: null, frozen: false });
  }, 2000);

  test("A session shutdown that lands late after a normal take: the next take waits for it, then keeps recording", async () => {
    const native = (require("react-native-audio-api") as { native: Native }).native;
    await take.startTake({ quran, page: 1 });
    expect(store.get().status).toBe("listening");
    native.hold = true; // the session's shutdown stalls
    await take.stopTake();
    await settle();
    expect(store.get().status).toBe("idle");
    expect(native.held).toHaveLength(1);

    native.hold = false;
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
      const second = take.startTake({ quran, page: 1 });
      await jest.advanceTimersByTimeAsync(10_000);
      expect(store.get().status).toBe("loading");
      native.land(); // the first take's shutdown lands at last
      await second;
    } finally {
      jest.useRealTimers();
    }
    expect(store.get().status).toBe("listening");
    expect(native).toMatchObject({ active: true, focus: true });
    native.recording?.feed();
    expect(sessions[1].pushed).toHaveLength(1);

    await take.stopTake();
    await settle();
    expect(native).toMatchObject({ active: false, focus: false, recording: null });
  }, 2000);

  test("Stop while a new take waits for the last take's late shutdown: idle at once, and the mic stays off once it lands", async () => {
    const native = (require("react-native-audio-api") as { native: Native }).native;
    await take.startTake({ quran, page: 1 });
    native.hold = true; // the session's shutdown stalls
    await take.stopTake();
    await settle();
    native.hold = false;
    const second = take.startTake({ quran, page: 1 }).catch(() => {});
    await settle();
    expect(store.get().status).toBe("loading");

    await take.stopTake();
    await second;
    expect(store.get().status).toBe("idle");
    native.land();
    await settle();
    expect(native).toMatchObject({ active: false, focus: false, recording: null });
  }, 2000);

  test("A stalled native start, Stop, then a new start: Stop ends the take at once, the new take waits for the release, records, and its Stop releases the mic", async () => {
    const native = (require("react-native-audio-api") as { native: Native }).native;
    native.hold = true; // the audio session's native calls stall
    const first = take.startTake({ quran, page: 1 }).catch(() => {});
    await settle();
    expect(native.held).toHaveLength(1);
    await take.stopTake();
    await first;
    expect(store.get().status).toBe("idle");

    native.hold = false;
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
      const second = take.startTake({ quran, page: 1 });
      await jest.advanceTimersByTimeAsync(10_000);
      expect(store.get().status).toBe("loading");
      native.land(); // the first take's activation lands at last, and its release follows
      await second;
    } finally {
      jest.useRealTimers();
    }
    expect(store.get().status).toBe("listening");
    await settle();
    expect(native).toMatchObject({ active: true, focus: true });
    native.recording?.feed();
    expect(sessions[1].pushed).toHaveLength(1);

    await take.stopTake();
    await settle();
    expect(native).toMatchObject({ active: false, focus: false, recording: null });
  }, 2000);
});

describe("failures and interruptions", () => {
  test("An engine load that fails while a pause waits shows the error, and Resume doesn't start the mic", async () => {
    const load = deferred();
    loadEngine.mockReturnValue(load.promise);
    const started = take.startTake({ quran, page: 1, source }).catch(() => {});
    await settle();
    const paused = take.pauseTake("background");
    load.reject(new Error("model missing"));
    await Promise.all([started, paused]);
    expect(store.get()).toMatchObject({ status: "error", error: "model missing" });
    await take.resumeTake();
    expect(source.starts).toHaveLength(0);
    expect(store.get().status).toBe("error");
  });

  test("Resume of a take whose session has ended shows an error instead of listening", async () => {
    await listening();
    await take.pauseTake("interrupted");
    sessions[0].state = "ended";
    await take.resumeTake();
    expect(source.starts).toHaveLength(1);
    expect(store.get().status).toBe("error");
  });

  test("An inference error from a session retired by a rollover leaves the take listening", async () => {
    await listening();
    source.feed(1000);
    const held = deferred();
    sessions[0].gate = held.promise;
    source.feed(100); // this push is still being recognized when the take rolls on
    const last = quran.surahs[0].ayahs;
    sessions[0].emit(locked(word(1, last, quran.ayahAt(1, last)!.words.length), 900));
    await settle();
    expect(sessions).toHaveLength(2);
    sessions[0].fail = new Error("ORT failed");
    held.resolve();
    await settle();
    expect(store.get().status).toBe("listening");
    expect(source.running).toBe(true);
  });

  test("An interruption reported by an earlier take's mic doesn't pause the next take", async () => {
    await listening();
    const lostOfFirst = source.lost!;
    await take.stopTake();
    source = new FakeSource();
    const started = take.startTake({ quran, page: 1, source });
    await settle();
    source.starts[0].resolve();
    await started;
    lostOfFirst("interrupted");
    await settle();
    expect(store.get().status).toBe("listening");
    expect(source.running).toBe(true);
  });

  test("Stop from paused releases the mic once", async () => {
    await listening();
    await take.pauseTake("interrupted");
    await take.stopTake();
    expect(source.stops).toBe(1);
    expect(store.get().status).toBe("idle");
  });

  test("Audio at a rate other than 16 kHz never reaches the tape: the take stops with an error", async () => {
    await listening();
    source.sink!(new Float32Array(4800).fill(0.25), 48_000);
    await settle();
    expect(store.get().status).toBe("error");
    expect(source.running).toBe(false);
  });
});

describe("operations the lifecycle has no edge for are dropped", () => {
  test("a second Start while a take listens", async () => {
    await listening();
    await take.startTake({ quran, page: 1, source: new FakeSource() });
    expect(sessions).toHaveLength(1);
    expect(store.get().status).toBe("listening");
  });

  test("Resume while listening, and Stop when idle", async () => {
    await listening();
    await take.resumeTake();
    expect(source.starts).toHaveLength(1);
    await take.stopTake();
    await take.stopTake();
    expect(store.get().status).toBe("idle");
  });
});

describe("session handovers", () => {
  test("Stop keeps the positions the session reports while it drains", async () => {
    await listening();
    source.feed(500);
    const g = quran.gOf(word(1, 1, 3))!;
    sessions[0].final = [locked(word(1, 1, 3), 400)];
    await take.stopTake();
    expect(store.get().said.has(g)).toBe(true);
  });

  test("a guess from the drain of a take that found nobody isn't a word the reader said, and the take still counts as never found", async () => {
    const { neverFound } = require("../../reader/feedback") as typeof import("../../reader/feedback");
    const started = take.startTake({ quran, page: 1, source, teacher: true }).catch(() => {});
    await settle();
    source.starts[0].resolve();
    await started;
    source.feed(500);
    // What the tracker makes of a quiet room on page 1: an ambiguous word of the passage's opening, at Stop only.
    sessions[0].final = [{ ...locked(word(1, 5, 3), 400), expected: null, state: "ambiguous" }];
    await take.stopTake();
    expect(store.get().tracker).toBe("ambiguous");
    expect(store.get().said.size).toBe(0);
    expect(neverFound(store.get())).toBe(true);
  });

  test("an ambiguous word of the opening counts at Stop once the take has found the reader", async () => {
    await listening();
    source.feed(500);
    const ambiguous = (w: number, timeMs: number): PositionEvent => ({ ...locked(word(1, 1, w), timeMs), state: "ambiguous" });
    sessions[0].emit(ambiguous(1, 200));
    sessions[0].final = [ambiguous(2, 400)];
    await take.stopTake();
    expect([...store.get().said]).toEqual([1, 2].map((w) => quran.gOf(word(1, 1, w))));
  });

  test("Rolling on into the next surah hands the next session the audio the last one hadn't placed yet", async () => {
    await listening();
    source.feed(1000);
    const last = quran.surahs[0].ayahs;
    // The tracker reaches Al-Fatiha's last word 400 ms in; 600 ms more audio is already queued on that session.
    sessions[0].emit(locked(word(1, last, quran.ayahAt(1, last)!.words.length), 400));
    await settle();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].passage).toMatchObject({ surah: 2, fromAyah: 1 });
    expect(sessions[1].pushed.reduce((n, p) => n + p.length, 0)).toBe(600 * 16);
  });
});

describe("a rollover during Stop", () => {
  test("Stop's drain that reaches the surah's last word hands the rest of the audio to the next surah, and drains it", async () => {
    await listening();
    source.feed(1000);
    const last = quran.surahs[0].ayahs;
    const lastWord = word(1, last, quran.ayahAt(1, last)!.words.length);
    // Recognized only while the session drains: the tracker reaches Al-Fatiha's last word 400 ms in.
    sessions[0].final = [locked(lastWord, 400)];
    await take.stopTake();
    expect(store.get().status).toBe("idle");
    expect(store.get().said.has(quran.gOf(lastWord)!)).toBe(true);
    expect(sessions).toHaveLength(2);
    expect(sessions[1].passage).toMatchObject({ surah: 2, fromAyah: 1 });
    expect(sessions[1].pushed.reduce((n, p) => n + p.length, 0)).toBe(600 * 16);
    expect(sessions.map((s) => s.state)).toEqual(["ended", "ended"]);
  });
});

describe("reports cut from the take", () => {
  const consent = { policy: "tilawa-help-report", version: "2026-11-report-1", send: true as const, training: false, publicDataset: false };
  const confirmed = (id: string, timeMs: number, ref: WordRef): EngineEvent => ({
    type: "checker",
    v: 1,
    id,
    timeMs,
    state: "confirmed",
    errorClass: "wrong_word",
    location: ref,
    confidence: 0.9,
  });
  /** Rolls the take on into surah 2 at the live session's event time `atMs`. */
  const rollOver = async (atMs: number) => {
    const last = quran.surahs[0].ayahs;
    sessions[0].emit(locked(word(1, last, quran.ayahAt(1, last)!.words.length), atMs));
    await settle();
    expect(sessions).toHaveLength(2);
  };

  test("a missed mistake reported 5:16 in sends 0:16–5:16, from each session it spans", async () => {
    await listening();
    source.feed(300_000);
    await rollOver(300_000);
    source.feed(16_000);
    await take.stopTake();
    const clip = await take.cutReport("missed_mistake", consent);
    expect([clip.fromMs, clip.toMs]).toEqual([16_000, 316_000]);
    expect(clip.reports.map((r) => [r.sessionId, r.audio.startMs, r.audio.durationMs])).toEqual([
      [sessions[0].id, 16_000, 284_000],
      [sessions[1].id, 0, 16_000],
    ]);
    expect(clip.reports.map((r) => r.incidents[0].kind)).toEqual(["missed_mistake", "missed_mistake"]);
  });

  test("a mistake 5:15 in is reported with the audio around it", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 1, 1), 0));
    source.feed(316_000);
    sessions[0].emit(confirmed("1", 315_000, word(1, 2, 2)));
    await take.stopTake();
    const [id] = store.get().mistakes.keys();
    const clip = await take.cutReport("false_warning", consent, id);
    expect([clip.fromMs, clip.toMs]).toEqual([305_000, 316_000]);
    expect(clip.reports[0].audio).toMatchObject({ startMs: 305_000, durationMs: 11_000, truncatedStart: false, truncatedEnd: true });
  });

  test("a mistake's clip runs from 10 s before it was first suspected to 5 s after it was confirmed", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 1, 1), 0));
    source.feed(40_000);
    sessions[0].emit({ ...confirmed("1", 19_000, word(1, 2, 2)), state: "suspected" } as EngineEvent);
    sessions[0].emit(confirmed("1", 33_000, word(1, 2, 2)));
    await take.stopTake();
    const [id] = store.get().mistakes.keys();
    const clip = await take.cutReport("false_warning", consent, id);
    expect([clip.fromMs, clip.toMs]).toEqual([9_000, 38_000]);
    expect(clip.reports[0].incidents[0]).toMatchObject({ startMs: 19_000, endMs: 33_000, eventIds: ["1"] });
  });

  test("a mistake whose moment has left the 5-minute tape has no audio to send", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 1, 1), 0));
    source.feed(10_000);
    sessions[0].emit(confirmed("1", 9_000, word(1, 2, 2)));
    // 5:12 in, the tape starts at 0:12: only the 3 s after the mistake would be left, not the mistake itself.
    source.feed(302_000);
    await take.stopTake();
    const [id] = store.get().mistakes.keys();
    await expect(take.cutReport("false_warning", consent, id)).rejects.toBeInstanceOf((require("../tape") as typeof import("../tape")).AudioExpired);
  });

  test("a report about a mistake comes from the session that owns it, with that session's checker id", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 1, 1), 0));
    source.feed(2_000);
    sessions[0].emit(confirmed("1", 1_500, word(1, 2, 2)));
    await rollOver(2_000);
    source.feed(2_000);
    sessions[1].emit(confirmed("1", 1_000, word(2, 1, 1)));
    source.feed(6_000); // still listening: each clip waits for its five seconds after the mistake
    await settle();
    const ids = [...store.get().mistakes.keys()];
    expect(ids).toHaveLength(2);
    for (const [i, id] of ids.entries()) {
      const { reports } = await take.cutReport("false_warning", consent, id);
      expect(reports[0].sessionId).toBe(sessions[i].id);
      expect(reports[0].incidents[0].eventIds).toEqual(["1"]);
    }
  });
});

test("every session of a take starts with the take's policy, and the state knows the take checks pronunciation", async () => {
  const policy = { pronunciation: { classes: ["madd_natural"] as const } };
  const started = take.startTake({ quran, page: 1, source, policy }).catch(() => {});
  await settle();
  expect(store.get().pronunciation).toBe(true);
  source.starts[0].resolve();
  await started;
  expect(sessions[0].policy).toBe(policy);
  await take.stopTake();
  // The next take without Pronunciation Mode starts plain again.
  const plain = take.startTake({ quran, page: 1, source }).catch(() => {});
  await settle();
  expect(store.get().pronunciation).toBe(false);
  source.starts[1].resolve();
  await plain;
  expect(sessions[1].policy).toEqual({});
  await take.stopTake();
});

test("Teacher mode's memorization sessions confirm a skip after one word read on past it, keeping the take's policy; free recitation is unchanged", async () => {
  const policy = { pronunciation: true, minConfidence: 0.5 };
  const started = take.startTake({ quran, page: 1, source, policy, teacher: true }).catch(() => {});
  await settle();
  source.starts[0].resolve();
  await started;
  const early = { ...policy, confirmOmission: { afterWords: 1 } };
  expect(sessions[0].policy).toEqual(early);
  // Lost before the first lock: the free recitation fallback keeps the take's policy as it is.
  const lostAt = (timeMs: number): EngineEvent => ({ type: "position", v: 1, timeMs, referenceVersion: "ref-v2", expected: null, observed: [], state: "lost" });
  sessions[0].emit(lostAt(500));
  sessions[0].emit(lostAt(5_000));
  await settle();
  expect(sessions[1].mode).toBe("free");
  expect(sessions[1].policy).toBe(policy);
  // The lock hands back to memorization, which confirms skips early again.
  sessions[1].emit(locked(word(2, 1, 1), 5_500));
  await settle();
  expect(sessions[2].mode).toBe("memorization");
  expect(sessions[2].policy).toEqual(early);
  await take.stopTake();
});

test("a Teacher take's own omission policy wins over the early one", async () => {
  const policy = { confirmOmission: { afterWords: 3 } };
  const started = take.startTake({ quran, page: 1, source, policy, teacher: true }).catch(() => {});
  await settle();
  source.starts[0].resolve();
  await started;
  expect(sessions[0].policy).toEqual(policy);
  await take.stopTake();
});

test("Teacher mode's beep beep at a skip silences the mic's audio the same way, for the beeps and their tail", async () => {
  const { beep, openChime, closeChime, BEEP_QUIET_MS, QUIET_MS } = require("../chime") as typeof import("../chime");
  expect(BEEP_QUIET_MS).toBeGreaterThan(QUIET_MS); // two beeps run longer than the one blip
  await listening();
  const now = jest.spyOn(Date, "now").mockReturnValue(10_000);
  await openChime();
  beep();
  now.mockReturnValue(10_000 + QUIET_MS);
  source.feed(100);
  now.mockReturnValue(10_000 + BEEP_QUIET_MS - 1);
  source.feed(100);
  now.mockReturnValue(10_000 + BEEP_QUIET_MS);
  source.feed(100);
  now.mockRestore();
  await closeChime();
  expect(sessions[0].pushed.map((p) => [p.length, Math.max(...p)])).toEqual([
    [1600, 0],
    [1600, 0],
    [1600, 0.25],
  ]);
  await take.stopTake();
});

test("while a mistake sound plays, the mic's audio reaches the session and the tape as silence of the same length; before and after, as heard", async () => {
  const { chime, openChime, closeChime, QUIET_MS } = require("../chime") as typeof import("../chime");
  const { reportAudio } = require("@tilawa/core/report") as typeof import("@tilawa/core/report");
  await listening();
  const now = jest.spyOn(Date, "now").mockReturnValue(10_000);
  await openChime();
  source.feed(100);
  chime();
  now.mockReturnValue(10_000 + QUIET_MS - 1);
  source.feed(100);
  now.mockReturnValue(10_000 + QUIET_MS);
  source.feed(100);
  now.mockRestore();
  await closeChime();
  // The session's clock counts every sample: each buffer arrives whole.
  expect(sessions[0].pushed.map((p) => [p.length, Math.max(...p)])).toEqual([
    [1600, 0.25],
    [1600, 0],
    [1600, 0.25],
  ]);
  await take.stopTake();
  const consent = { policy: "tilawa-help-report", version: "2026-11-report-1", send: true as const, training: false, publicDataset: false };
  const [report] = (await take.cutReport("missed_mistake", consent)).reports;
  const wav = reportAudio(report)!;
  const sample = (i: number) => new DataView(wav.buffer, wav.byteOffset + 44).getInt16(i * 2, true);
  expect([sample(1599), sample(1600), sample(3199), sample(3200)]).toEqual([8192, 0, 0, 8192]);
});

describe("free recitation fallback only at the start of a take", () => {
  const lostAt = (timeMs: number): EngineEvent => ({
    type: "position",
    v: 1,
    timeMs,
    referenceVersion: "ref-v3",
    expected: null,
    observed: [],
    state: "lost",
  });

  test("digital silence cannot earn a word, but even one quiet sample lets the tracker through", async () => {
    await listening();
    source.sink!(new Float32Array(1600), 16000);
    sessions[0].emit(locked(word(1, 1, 2), 100));
    expect(store.get().said.size).toBe(0);
    const quiet = new Float32Array(1600);
    quiet[800] = 1 / 32768;
    source.sink!(quiet, 16000);
    sessions[0].emit(locked(word(1, 1, 2), 200));
    expect(store.get().said.size).toBeGreaterThan(0);
    expect(sessions[0].pushed).toHaveLength(2);
    await take.stopTake();
  });

  test("once locked onto a passage, staying lost never switches to free recitation", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 1, 2), 500));
    sessions[0].emit(lostAt(1_000));
    sessions[0].emit(lostAt(6_000));
    await settle();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].mode).toBe("memorization");
    await take.stopTake();
  });

  test("the store follows the live session's tracker state, not a retired one's", async () => {
    await listening();
    sessions[0].emit(lostAt(500));
    expect(store.get().tracker).toBe("lost");
    sessions[0].emit(locked(word(1, 1, 2), 600));
    expect(store.get().tracker).toBe("locked");
    // Al-Fātiḥah's last word rolls the take on into Al-Baqarah; the retired session's positions no longer count.
    const last = quran.surahs[0].ayahs;
    sessions[0].emit(locked(word(1, last, quran.ayahAt(1, last)!.words.length), 900));
    await settle();
    expect(sessions).toHaveLength(2);
    sessions[0].emit(lostAt(1_000));
    expect(store.get().tracker).toBe("locked");
    await take.stopTake();
  });

  test("staying lost before the first lock falls back to free recitation, then hands back to memorization once locked", async () => {
    await listening();
    sessions[0].emit(lostAt(500));
    sessions[0].emit(lostAt(5_000));
    await settle();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].mode).toBe("free");
    // Locking in free recitation at surah 2 ayah 1 hands over to a memorization session on surah 2.
    sessions[1].emit(locked(word(2, 1, 1), 5_500));
    await settle();
    expect(sessions).toHaveLength(3);
    expect(sessions[2].mode).toBe("memorization");
    // Staying lost after locking never drops back to free recitation.
    sessions[2].emit(lostAt(6_000));
    sessions[2].emit(lostAt(12_000));
    await settle();
    expect(sessions).toHaveLength(3);
    await take.stopTake();
  });
});

describe("a take that begins on a later surah of the page", () => {
  test("the first lock past the declared passage re-anchors there and drops the first session's findings", async () => {
    // Page 603 opens with Al-Kāfirūn (109); the reader starts at An-Nasr (110).
    const started = take.startTake({ quran, page: 603, source }).catch(() => {});
    await settle();
    source.starts[0].resolve();
    await started;
    expect(sessions[0].passage).toMatchObject({ surah: 109, fromAyah: 1 });
    // The SDK checks An-Nasr's audio against Al-Kāfirūn: a wrong word at 109:1:2, even before the lock.
    sessions[0].emit({ type: "checker", v: 1, id: "1", timeMs: 5_280, state: "suspected", errorClass: "wrong_word", location: word(109, 1, 2), confidence: 0.9 });
    sessions[0].emit(locked(word(110, 1, 4), 5_320));
    await settle();
    expect(sessions).toHaveLength(2);
    expect(sessions[1]).toMatchObject({ mode: "memorization", passage: { surah: 110, fromAyah: 1 } });
    expect(sessions[0].state).toBe("disposed");
    expect(store.get().mistakes.size).toBe(0);
    expect(store.get().current).toBe(quran.gOf(word(110, 1, 4)));
    // A later verdict from the dropped session never arrives.
    sessions[0].emit({ type: "checker", v: 1, id: "1", timeMs: 18_560, state: "confirmed", errorClass: "wrong_word", location: word(109, 1, 2), confidence: 0.9 });
    expect(store.get().mistakes.size).toBe(0);
    await take.stopTake();
  });

  test("nothing is marked before the first lock: a lock on the passage shows what was held, one off it drops it", async () => {
    const wrong = (id: string, at: WordRef, timeMs: number, state = "suspected") =>
      ({ type: "checker", v: 1, id, timeMs, state, errorClass: "wrong_word", location: at, confidence: 0.9 }) as EngineEvent;
    const confirmed: string[] = [];
    const started = take.startTake({ quran, page: 603, source, onConfirmed: (id) => confirmed.push(id) }).catch(() => {});
    await settle();
    source.starts[0].resolve();
    await started;
    sessions[0].emit(wrong("1", word(109, 1, 2), 900));
    sessions[0].emit(wrong("1", word(109, 1, 2), 950, "confirmed"));
    expect(store.get().mistakes.size).toBe(0);
    expect(confirmed).toEqual([]);
    sessions[0].emit(locked(word(109, 1, 3), 1_000));
    expect(store.get().mistakes.size).toBe(1);
    expect(confirmed).toEqual([`${sessions[0].id}:1`]);
    sessions[0].emit(wrong("2", word(109, 2, 1), 2_000));
    expect(store.get().mistakes.size).toBe(2);
    await take.stopTake();
  });

  test("the session that takes over hears the take from its start, so the opening words count", async () => {
    const started = take.startTake({ quran, page: 603, source }).catch(() => {});
    await settle();
    source.starts[0].resolve();
    await started;
    source.feed(6_000);
    sessions[0].emit(locked(word(110, 1, 4), 5_900));
    await settle();
    expect(sessions[1].now()).toBe(6_000);
    // The next surah's session is handed only what the last one hadn't placed, as on any rollover.
    source.feed(4_000);
    sessions[1].emit(locked(word(110, 3, 7), 9_900));
    await settle();
    expect(sessions[2]).toMatchObject({ passage: { surah: 111, fromAyah: 1 } });
    expect(sessions[2].now()).toBe(100);
    await take.stopTake();
  });

  test("a first lock inside the declared passage keeps its session", async () => {
    await listening();
    sessions[0].emit(locked(word(1, 3, 1), 500));
    await settle();
    expect(sessions).toHaveLength(1);
    await take.stopTake();
  });
});
