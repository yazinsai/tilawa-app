/**
 * One recitation take: engine → session(s) → ReciteState, with a tape of its audio for reports. The take anchors a
 * memorization session on the first āyah in view through the end of its surah, and rolls on into the next surah when
 * that range ends. Before the first lock only, if the tracker stays lost (e.g. the reader began on another page), it
 * falls back to free recitation to find their spot and immediately hands back to memorization once locked; after
 * locking, it stays in memorization mode until stopped. A first lock off the declared passage (the reader began on a
 * later surah of the page) re-anchors it there. Until that first lock nobody knows what is being recited, so checker
 * events wait for it: a lock on the passage lets them through, any other drops them. The session anchored by the first
 * lock hears the take from its opening words; every later one, only the audio the old one hadn't placed yet.
 *
 * One owner runs every lifecycle operation (start, pause, resume, stop, fail) one at a time, along the edges of
 * `LIFECYCLE`; an operation with no edge from the current phase is dropped. Stop, pause and failure cancel a startup
 * or resume still in flight, without waiting for a mic start that never settles. Before the state says paused, idle
 * or error, the mic's callbacks are disarmed and its release has begun; the native release finishes in the background,
 * and the next mic start waits for it (see `microphone`). Failures and interruptions count only for the take, and the
 * session, they came from.
 */
import type { EngineEvent, SessionPolicy, TilawaSession } from "@tilawa/core";
import type { IncidentKind, ReportConsent } from "@tilawa/core/report";
import type { Quran } from "../quran";
import { microphone, play, within } from "./audio";
import { muffle } from "./chime";
import { hearLevel } from "./level";
import type { AudioSource } from "./audio";
import { loadEngine } from "./engine";
import { debugStore, heardOf } from "./debug";
import { actionOf } from "./events";
import type { PauseReason, ReciteAction } from "./state";
import { reciteStore } from "./store";
import { createTape } from "./tape";
import type { Clip } from "./tape";

/** Session-clock ms the tracker may stay lost in a memorization session before free recitation takes over. */
const LOST_MS = 4000;
/** The most audio a new session is handed from the one it replaces. */
const HANDOFF_MS = 3000;
/** The most of the take's opening the session anchored by the first lock is handed: about 3 s of work on a phone. */
const OPENING_MS = 15_000;
/** The longest Stop waits for the sessions to place the audio they were handed, before it drops them. */
const DRAIN_MS = 5000;
/** The only rate the take, its sessions and its tape take audio at. */
const RATE = 16_000;
const REPORT_SOURCE = "tilawa-app";

export type Phase = "idle" | "starting" | "listening" | "paused" | "resuming" | "stopping" | "failed";
type Step = "start" | "ready" | "pause" | "resume" | "resumeFailed" | "stop" | "stopped" | "fail";

/** The take's legal transitions. "starting" and "resuming" end in "ready", or yield to a pause, stop or failure. */
export const LIFECYCLE: Record<Phase, Partial<Record<Step, Phase>>> = {
  idle: { start: "starting" },
  failed: { start: "starting" },
  starting: { ready: "listening", pause: "paused", stop: "stopping", fail: "failed" },
  listening: { pause: "paused", stop: "stopping", fail: "failed" },
  paused: { pause: "paused", resume: "resuming", stop: "stopping", fail: "failed" },
  resuming: { ready: "listening", resumeFailed: "paused", pause: "paused", stop: "stopping", fail: "failed" },
  stopping: { stopped: "idle" },
};

/** Dev only: one line per change of tracker state or word, and every checker event. */
let lastLogged = "";
function devLog(e: EngineEvent, mode: string, pushedMs: number) {
  const ref = (w?: { surah: number; ayah: number; word: number }) => (w ? `${w.surah}:${w.ayah}:${w.word}` : "-");
  if (e.type === "position") {
    const key = `${e.state} ${ref(e.observed[0]?.word)}`;
    if (key === lastLogged) return;
    lastLogged = key;
    const prefix = e.observed[0]?.prefix ? ` prefix=${e.observed[0].prefix}` : "";
    // lag: audio already pushed past the event's own time, i.e. how far the position trails the newest audio.
    console.log(`[pos] ${mode} t=${Math.round(e.timeMs)}ms ${key} expected=${ref(e.expected ?? undefined)}${prefix} lag=${Math.round(pushedMs - e.timeMs)}ms`);
  } else if (e.type === "checker") {
    console.log(`[chk] t=${Math.round(e.timeMs)}ms ${e.state}${e.due ? " due" : ""} ${e.errorClass} at ${ref(e.location)} expected=${e.expected ?? "-"} heard=${e.observed ?? "-"}`);
  }
}

/** Dev only: how long each 100 ms buffer takes from pushAudio to its events (RTF when the listener keeps up). */
const cost = { n: 0, audioMs: 0, workMs: 0, worstMs: 0 };
function notePush(workMs: number, audioMs: number) {
  cost.n++;
  cost.audioMs += audioMs;
  cost.workMs += workMs;
  cost.worstMs = Math.max(cost.worstMs, workMs);
  if (cost.n % 50) return;
  console.log(`[perf] pushAudio ${cost.n} buffers: mean ${(cost.workMs / cost.n).toFixed(1)} ms, worst ${cost.worstMs.toFixed(1)} ms per ${(cost.audioMs / cost.n).toFixed(0)} ms of audio, RTF ${(cost.workMs / cost.audioMs).toFixed(3)}`);
}

export type TakeOptions = {
  quran: Quran;
  /** First page in view: the take anchors on its first āyah. */
  page: number;
  source?: AudioSource;
  /** Pseudonymous id carried by reports from this take. */
  contributor?: string;
  /** Called with each confirmed mistake's id (see `Mistake.id`). */
  onConfirmed?: (mistakeId: string) => void;
  /** Every session of the take starts with this policy (Pronunciation Mode); a change applies from the next take. */
  policy?: SessionPolicy;
  /** The mistake sound: the mic opens its player (see `microphone`); a change applies from the next take. */
  sound?: boolean;
  /** Teacher mode: hold the reader at each mistake (see `Hold`), and play their attempt back. */
  teacher?: boolean;
  /** Debug view: record what the listener, tracker and checker said into `debugStore`; a change applies from the next take. */
  debug?: boolean;
};

type Take = ReturnType<typeof begin>;

let phase: Phase = "idle";
/** The current take, or the last one: its tape stays for reports until the next take starts. */
let take: Take | null = null;
let queue: Promise<void> = Promise.resolve();
/**
 * Stops, pauses and failures waiting behind the running operation, each with whether it still applies: a startup or
 * resume in flight yields to any that does.
 */
const waiting = new Set<{ applies: () => boolean }>();
const mustYield = () => [...waiting].some((w) => w.applies());
const always = () => true;

/**
 * The startup or resume in flight, and the step it is on. Stop and failure abort it at once, whatever the step. A
 * pause aborts only the mic start: the engine load carries on so the take pauses with its session open, and the
 * permission prompt is the reader's to answer (Android reports it as the app leaving), so a pause then waits for it.
 */
type Flight = { ctl: AbortController; step: "load" | "permit" | "mic" };
let flight: Flight | null = null;

/** The abort of a startup or resume: the operation that asked for it takes over. */
class Cancelled extends Error {}

/** `p`, or a `Cancelled` rejection as soon as `signal` aborts; `p` is left to settle on its own. */
function until<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new Cancelled("cancelled"));
    };
    signal.addEventListener("abort", abort);
    if (signal.aborted) abort();
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function move(step: Step): boolean {
  const to = LIFECYCLE[phase][step];
  if (__DEV__) console.log(`[take] ${phase} --${step}--> ${to ?? "(dropped)"}`);
  if (to) phase = to;
  return to !== undefined;
}

/** Runs `op` after every operation before it. `cancels` marks a stop, pause or failure, and says whether it still applies. */
function run(op: () => Promise<void>, cancels?: () => boolean): Promise<void> {
  const entry = cancels && { applies: cancels };
  if (entry) waiting.add(entry);
  const p = queue.then(() => {
    if (entry) waiting.delete(entry);
    return op();
  });
  queue = p.catch((e) => void (__DEV__ && console.warn("[tilawa] take", e)));
  return p;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Starts a take unless one is running. Resolves once audio flows, or rejects (state goes to `error`). */
export function startTake(o: TakeOptions): Promise<void> {
  return run(async () => {
    if (!move("start")) return;
    take?.dispose();
    reciteStore.dispatch({ type: "start", at: Date.now(), pronunciation: !!o.policy?.pronunciation, teacher: !!o.teacher });
    const t = (take = begin(o));
    const f = (flight = { ctl: new AbortController(), step: "load" });
    try {
      await until(t.open(), f.ctl.signal);
      if (mustYield()) return; // a queued stop, pause or failure takes it from "starting"
      await t.listen(f);
      if (mustYield()) return;
      move("ready");
      reciteStore.dispatch({ type: "listening" });
    } catch (e) {
      if (e instanceof Cancelled) return;
      // A real failure wins over a waiting pause: a take without a session must not look resumable.
      t.release();
      t.close();
      move("fail");
      reciteStore.dispatch({ type: "fail", error: message(e) });
      throw e;
    } finally {
      flight = null;
    }
  });
}

/** Stops the mic and ends the session, so the final positions and checker events are in the state before it resolves. */
export function stopTake(): Promise<void> {
  reciteStore.dispatch({ type: "stop" }); // the button says "stopping" at once
  flight?.ctl.abort();
  return run(async () => {
    if (!move("stop")) return;
    const t = take!;
    t.release();
    // A stalled inference doesn't hold the take: past DRAIN_MS its sessions are dropped undrained.
    if (!(await within(t.end(), DRAIN_MS))) t.close();
    move("stopped");
    reciteStore.dispatch({ type: "stopped" });
  }, always);
}

/**
 * Pauses the take: the mic stops and the session waits, so a resume carries on with the same position, marks and
 * report audio. Called on an interruption, a stalled mic, or when the app leaves the foreground, even mid-startup.
 * `applies` says whether the reason still holds: Android reports its permission prompt as the app leaving the
 * foreground, and that is over by the time the mic has started.
 */
export function pauseTake(reason: PauseReason, applies: () => boolean = always): Promise<void> {
  return pause(reason, applies, null);
}

/** `pauseTake`, for the take `from` only when given (a mic's interruption): another take is left alone. */
function pause(reason: PauseReason, applies: () => boolean, from: Take | null): Promise<void> {
  const mine = () => from === null || take === from;
  if (mine() && applies() && flight?.step === "mic") flight.ctl.abort();
  return run(
    async () => {
      if (!mine() || !LIFECYCLE[phase].pause) return;
      // A startup or resume that yielded to this pause ends paused; a listening take pauses only if it still applies.
      if (phase === "listening" && !applies()) return;
      take!.release();
      move("pause");
      reciteStore.dispatch({ type: "pause", reason, at: Date.now() });
    },
    () => mine() && applies(),
  );
}

/** Restarts the mic of a paused take. If the mic still isn't available, the take stays paused. */
export function resumeTake(): Promise<void> {
  return run(async () => {
    if (!LIFECYCLE[phase].resume || mustYield()) return;
    const t = take!;
    if (!t.hasSession) {
      t.close();
      move("fail");
      reciteStore.dispatch({ type: "fail", error: "This recitation has ended. Start a new one." });
      return;
    }
    move("resume");
    const f = (flight = { ctl: new AbortController(), step: "permit" });
    try {
      await t.listen(f);
      if (mustYield()) return;
      move("ready");
      reciteStore.dispatch({ type: "resume", at: Date.now() });
    } catch (e) {
      if (e instanceof Cancelled) return;
      if (__DEV__) console.warn("[tilawa] resume failed", e);
      t.release();
      move("resumeFailed");
      reciteStore.dispatch({ type: "pause", reason: "interrupted", at: Date.now() });
    } finally {
      flight = null;
    }
  });
}

/** An error ends the take `from`: it stops listening and shows the error. Another take is left alone. */
function fail(from: Take, e: unknown): Promise<void> {
  if (take === from) flight?.ctl.abort();
  return run(
    async () => {
      if (take !== from || !move("fail")) return;
      from.release();
      from.close();
      reciteStore.dispatch({ type: "fail", error: message(e) });
    },
    () => take === from,
  );
}

/**
 * Reports cut from the current or last take's tape, with the take ms they cover. With `mistakeId` (see `Mistake.id`),
 * the clip around that mistake, from the session that owns it; without, the last five minutes of the take.
 */
/**
 * Teacher mode: plays the reader's attempt at mistake `mistakeId` back from the tape. The mic's audio is dropped
 * meanwhile, so neither the session nor the tape hears the playback. Resolves once it has played.
 */
export async function playAttempt(mistakeId: string): Promise<void> {
  const m = reciteStore.get().mistakes.get(mistakeId);
  const t = take;
  if (!t || !m) return;
  t.muted = true;
  try {
    await play(t.attempt(m));
  } finally {
    t.muted = false;
  }
}

export async function cutReport(kind: IncidentKind, consent: ReportConsent, mistakeId?: string): Promise<Clip> {
  if (!take) throw new Error("Nothing was recorded for this report");
  if (!mistakeId) return take.tape.recent(kind, consent);
  const m = reciteStore.get().mistakes.get(mistakeId);
  if (!m) throw new Error("Nothing was recorded for this moment");
  return take.tape.around(m.sessionId, m.checkerId, kind, consent);
}

type Live = {
  session: TilawaSession;
  passage?: readonly [number, number];
  unsubscribe: () => void;
  pushedMs: number;
  at: number;
  /** Debug view: how much of the session's evidence is in `debugStore`. */
  heard: number;
};

function begin({ quran, page, sound, teacher, debug, source = microphone({ sound, playback: teacher }), contributor, onConfirmed, policy }: TakeOptions) {
  const tape = createTape({ source: REPORT_SOURCE, contributor });
  let engine: Awaited<ReturnType<typeof loadEngine>>;
  let live: Live | null = null;
  const retired: Live[] = [];
  const ending: Promise<unknown>[] = [];
  let lostSince: number | null = null;
  /** True once the take has locked onto a passage: free recitation fallback only applies before the first lock. */
  let lockedOnce = false;
  let hasSignal = false;
  /** Shows the live session's checker events held back until the first lock. */
  let held: (() => void)[] = [];
  /** The listen that holds the mic: from the moment it starts the source, even part-started, to its release. */
  let holder: Flight | null = null;
  /** Set once the take has ended or failed: no more sessions, and no more handovers. */
  let closing = false;
  /** Set while the sessions drain at Stop: their positions come from the tracker's final flush. */
  let draining = false;
  /** Debug view: the last tracker state and word recorded, so only changes are. */
  let lastPos = "";

  /** Debug view: the listener's phonemes `l` decoded since the last call. */
  const hear = (l: Live) => {
    const ev = l.session.evidence();
    debugStore.add(...heardOf(ev.slice(l.heard), l.at));
    l.heard = ev.length;
  };
  /** Debug view: a tracker change or checker event of `l`. */
  const note = (l: Live, e: EngineEvent) => {
    if (e.type === "capabilities") return;
    const t = l.at + e.timeMs;
    if (e.type === "position") {
      const best = e.observed[0];
      const g = best ? quran.gOf(best.word) : null;
      const key = `${e.state} ${g}`;
      if (key === lastPos) return;
      lastPos = key;
      debugStore.add({ kind: "pos", t, state: e.state, g, expected: e.expected ? quran.gOf(e.expected) : null, confidence: best?.confidence ?? 0 });
    } else if (e.type === "checker") {
      const { id, state, errorClass, expected, observed, confidence, due } = e;
      debugStore.add({ kind: "chk", t, id: `${l.session.id}:${id}`, state, errorClass, g: quran.gOf(e.location), expected, observed, confidence, due });
    }
  };

  /** Makes `session` the live one; its clock's 0 is take ms `at`. */
  const attach = (session: TilawaSession, passage: readonly [number, number] | undefined, at: number) => {
    tape.join(session, at);
    const me: Live = { session, passage, at, unsubscribe: () => {}, pushedMs: 0, heard: 0 };
    if (debug) {
      const [a, b] = passage ? [quran.ayahOfG(passage[0]), quran.ayahOfG(passage[1])] : [];
      const range = a && b && `${a.s}:${a.a}–${b.a}`;
      debugStore.add({ kind: "session", t: at, mode: session.mode, passage: range });
    }
    me.unsubscribe = session.subscribe((e) => {
      if (__DEV__) devLog(e, session.mode, me.pushedMs);
      if (debug) {
        hear(me);
        note(me, e);
      }
      // A final flush can guess a word on all-zero input. Keep the audio clock intact but ignore those guesses.
      if (!hasSignal && me.pushedMs > 0) return;
      // Once a session is retired, only its checker verdicts still count.
      if (e.type === "position" && live !== me) return;
      if (e.type === "position") reciteStore.dispatch({ type: "tracker", state: e.state });
      // The final flush can guess a word when nobody recited: over a quiet room, pages 1 to 6 get an ambiguous one in
      // the passage's opening. Until something has placed the reader, only a locked position does so there.
      const guess = draining && !lockedOnce && e.type === "position" && e.state !== "locked";
      const a = guess ? null : actionOf(e, quran.gOf, session.id, passage);
      const show = () => {
        if (a) reciteStore.dispatch(a);
        if (a?.type === "checker" && a.event.state === "confirmed") onConfirmed?.(`${session.id}:${a.event.id}`);
      };
      if (a?.type === "checker" && !lockedOnce) return void held.push(show);
      show();
      if (e.type === "position" && live === me) watch(e.state, e.timeMs, a);
    });
    live = me;
    return me;
  };

  const push = (l: Live, pcm: Float32Array) => {
    const audioMs = (pcm.length / RATE) * 1000;
    l.pushedMs += audioMs;
    const t0 = performance.now();
    l.session
      .pushAudio(pcm, RATE)
      .then(() => {
        if (debug) hear(l);
        if (__DEV__) notePush(performance.now() - t0, audioMs);
      })
      .catch((e) => {
        // Only the live session's failure ends the take; a retired one's last verdicts are simply lost.
        if (e?.name === "SessionEndedError") return;
        if (l !== live) return void (__DEV__ && console.warn("[tilawa] a retired session failed", e));
        void fail(self, e);
      });
  };

  const retire = (l: Live) => {
    tape.leave(l.session);
    retired.push(l);
    ending.push(
      l.session
        .end()
        .catch(() => [])
        .finally(() => l.unsubscribe()),
    );
  };

  /** Drops a session that never had the reader's passage, with every finding it made: none of them are the reader's. */
  const discard = (l: Live) => {
    held = [];
    tape.leave(l.session);
    l.unsubscribe();
    l.session.dispose();
    reciteStore.dispatch({ type: "drop", sessionId: l.session.id });
  };

  /** Teacher mode holds a skip as soon as it is confirmed: one word read on past it is enough, unless the take says otherwise. */
  const declared = teacher ? { confirmOmission: { afterWords: 1 }, ...policy } : policy;
  /** A memorization session from `fromAyah` to the end of `surah`, and its first and last g. */
  const memorization = (surah: number, fromAyah: number) => {
    const s = quran.surahs[surah - 1];
    const first = quran.ayahAt(surah, fromAyah)!;
    const last = quran.ayahAt(surah, s.ayahs)!;
    return { session: engine.startMemorization({ surah, fromAyah, toAyah: s.ayahs }, declared), passage: [first.g0, quran.ayahEndG(last)] as const };
  };

  /** Ends the live session with `end` and makes `next` live, handing it the take's audio from take ms `from`. */
  const handOver = (next: { session: TilawaSession; passage?: readonly [number, number] }, from: number, end: (l: Live) => void) => {
    end(live!);
    const l = attach(next.session, next.passage, from);
    const carried = tape.since(from);
    if (carried.length) push(l, carried);
  };

  const watch = (state: string, timeMs: number, a: ReciteAction | null) => {
    if (!live || closing) return;
    const old = live;
    // The audio pushed to the old session after this event (its lag, up to HANDOFF_MS).
    const unplaced = Math.max(old.at + timeMs, tape.endMs - HANDOFF_MS);
    if (state === "lost") lostSince ??= timeMs;
    else lostSince = null;
    if (!lockedOnce && old.session.mode === "memorization" && lostSince !== null && timeMs - lostSince >= LOST_MS) {
      lostSince = null;
      handOver({ session: engine.startFreeRecitation(policy) }, unplaced, discard);
      if (__DEV__) console.log("[tilawa] lost at start: free recitation takes over");
      return;
    }
    if (a?.type === "locked") {
      // The first lock is off the passage the page declared: the reader began further on, e.g. on a later surah of the
      // page. The SDK counts the āyah either side of a passage as on it, so that session would check An-Nasr against
      // Al-Kāfirūn, the surah before it: it and its findings go, and the passage starts where the reader is.
      const off = !lockedOnce && old.passage && (a.g < old.passage[0] || a.g > old.passage[1]);
      lockedOnce = true;
      if (old.session.mode === "free" || off) {
        const ay = quran.ayahOfG(a.g);
        const s = quran.surahs[ay.s - 1];
        const endOfSurah = quran.ayahEndG(quran.ayahAt(ay.s, s.ayahs)!);
        if (a.g === endOfSurah) {
          if (ay.s < quran.surahs.length) handOver(memorization(ay.s + 1, 1), unplaced, discard);
        } else {
          // The lock comes a few words in: from the opening, the words before it count as said.
          handOver(memorization(ay.s, ay.a), Math.max(0, tape.endMs - OPENING_MS), discard);
        }
        if (__DEV__) console.log(`[tilawa] ${off ? "off-passage" : "free"} lock at ${ay.s}:${ay.a}: handed over to memorization`);
        return;
      }
      for (const show of held) show();
      held = [];
      // The passage ran to its surah's last word: roll on into the next surah.
      if (old.passage && a.g === old.passage[1]) {
        const next = quran.ayahOfG(a.g).s + 1;
        if (next > quran.surahs.length) return;
        handOver(memorization(next, 1), unplaced, retire);
        if (__DEV__) console.log(`[tilawa] rolled on into surah ${next}`);
      }
    }
  };

  /** PCM from the source: onto the tape and into the live session (silence while a mistake sound plays). Only 16 kHz. */
  const sink = (heard: Float32Array, rate: number) => {
    const l = live;
    if (!l || l.session.state !== "active" || self.muted) return;
    if (rate !== RATE) return void fail(self, new Error(`The microphone sent ${rate} Hz audio; Tilawa needs ${RATE} Hz`));
    const pcm = muffle(heard);
    if (!hasSignal) hasSignal = pcm.some((sample) => sample !== 0);
    tape.write(pcm);
    hearLevel(pcm);
    push(l, pcm);
  };
  const lost = (reason: PauseReason) => void pause(reason, always, self);

  const self = {
    tape,
    /** Teacher mode is playing an attempt back: the mic's audio is dropped. */
    muted: false,
    /** The reader's attempt at a mistake's word, from the tape. */
    attempt: (m: { sessionId: string; checkerId: string; g: number }) => tape.attempt(m.sessionId, m.checkerId, m.g, quran.gOf),
    /** Whether a session is open to carry on with. */
    get hasSession() {
      return !closing && live !== null && live.session.state === "active";
    },
    /** Loads the engine and opens the first session, on the first āyah of `page`, unless the take ended meanwhile. */
    async open() {
      engine = await loadEngine(!!debug);
      if (closing) return;
      if (debug) debugStore.clear();
      const a = quran.firstAyahOnPage(page);
      const m = memorization(a.s, a.a);
      attach(m.session, m.passage, 0);
    },
    /** Asks for the mic, then starts it. `f` aborts either step; a start that completes after its abort is undone. */
    async listen(f: Flight) {
      if (source.permit) {
        f.step = "permit";
        await until(source.permit(), f.ctl.signal);
        // A pause that came while the prompt was up, and still holds, keeps the mic off.
        if (mustYield()) throw new Cancelled("a pause is waiting");
      }
      f.step = "mic";
      holder = f;
      // This start's audio and losses count only until it is cancelled or released, even if it completes later.
      const armed = () => holder === f && !f.ctl.signal.aborted;
      await until(
        source.start((pcm, rate) => armed() && sink(pcm, rate), (reason) => armed() && lost(reason), f.ctl.signal),
        f.ctl.signal,
      );
      tape.setRolling(true);
    },
    /**
     * Stops the mic if the take holds it, even part-started: its callbacks go quiet now, and the native release
     * (recorder, audio focus, audio session) finishes in the background.
     */
    release() {
      if (!holder) return;
      holder = null;
      tape.setRolling(false);
      source.stop().catch((e) => __DEV__ && console.warn("[tilawa] mic stop failed", e));
    },
    /**
     * Ends every session. The live one drains with its positions still counting; if its last words reach the end of
     * its surah, the next surah's session takes the audio after them (as on any rollover) and drains in turn.
     */
    async end() {
      draining = true;
      for (let l = live; l; l = live === l ? null : live) {
        await l.session.end().catch(() => []);
        if (live !== l) continue; // it rolled on while draining; retire() has ended it
        tape.leave(l.session);
        l.unsubscribe();
      }
      closing = true;
      live = null;
      await Promise.all(ending);
    },
    /** Drops the sessions without draining them (after a failure, or a drain that stalled). The tape stays for reports. */
    close() {
      closing = true;
      for (const l of [...retired, ...(live ? [live] : [])]) {
        tape.leave(l.session);
        l.unsubscribe();
        l.session.dispose();
      }
      live = null;
    },
    /** Drops everything, the tape's audio included: the next take is starting. */
    dispose() {
      self.close();
      tape.dispose();
    },
  };
  return self;
}
