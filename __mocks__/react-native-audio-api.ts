/**
 * Test double for react-native-audio-api, with the native module's app-wide state: one audio session, one audio focus,
 * and one recording slot. Turning the session off stops whichever recorder holds the slot (iOS: AudioAPIModule.mm,
 * setAudioSessionActivity), and a recorder can't start while another one records. While `hold` is set, session calls
 * and recorder starts wait in `held` until the test lands them, as a stalled native call would. A recorder's start and
 * stop run one after the other on its own lane, as in AudioRecorderHostObject.
 */
type Ready = (e: { buffer: { sampleRate: number; getChannelData: (c: number) => Float32Array }; numFrames: number }) => void;

export const native = {
  active: false,
  focus: false,
  /** The recorder that is recording, if any. */
  recording: null as AudioRecorder | null,
  hold: false,
  held: [] as (() => void)[],
  /** Set when a call that would block the JS thread came while a recorder start held the recorder's lock
   * (AudioRecorder.cpp, clearOnAudioReadyCallback and clearOnErrorCallback): the real app would freeze there. */
  frozen: false,
  /** The mistake sound's context while it runs, and the tones it has started. */
  player: null as AudioContext | null,
  tones: 0,
  /** The iOS session category last asked for. */
  category: undefined as string | undefined,
  /** Parts of recordings started so far, [offset, duration] in seconds, and what ends the one playing now. */
  parts: [] as [number, number][],
  finish: null as (() => void) | null,
  /** The length `decodeAudioData` gives a recording, in seconds; null when it can't be decoded. */
  decoded: 10 as number | null,
  /** Where the sound in that recording ends, in seconds; the rest is silence. */
  sounds: 10,
  /** Lands the oldest held session call. */
  land() {
    native.held.shift()?.();
  },
};

export const AudioManager = {
  requestRecordingPermissions: async () => "Granted",
  setSystemOptions: (o: { ios?: { category?: string } }) => void (native.category = o.ios?.category),
  observeAudioInterruptions: (type: string | false) => void (native.focus = type !== false),
  setAudioSessionActivity: (on: boolean) =>
    new Promise<boolean>((resolve) => {
      const land = () => {
        if (!on) native.recording = null;
        native.active = on;
        resolve(true);
      };
      if (native.hold) native.held.push(land);
      else land();
    }),
  addSystemEventListener: () => ({ remove() {} }),
};

export class AudioRecorder {
  private ready: Ready | null = null;
  private lane: Promise<unknown> = Promise.resolve();
  /** A start is running on the lane, holding the recorder's lock. */
  private starting = false;
  private onLane<T>(call: () => Promise<T>): Promise<T> {
    const p = this.lane.then(call);
    this.lane = p.catch(() => {});
    return p;
  }
  onAudioReady(_options: unknown, ready: Ready) {
    if (this.starting) native.frozen = true;
    this.ready = ready;
  }
  clearOnAudioReady() {
    if (this.starting) native.frozen = true;
    this.ready = null;
  }
  onError() {}
  clearOnError() {
    if (this.starting) native.frozen = true;
  }
  start() {
    return this.onLane(async () => {
      this.starting = true;
      if (native.hold) await new Promise<void>((land) => native.held.push(land));
      this.starting = false;
      if (native.recording && native.recording !== this) return { status: "error", message: "Another recording is already in progress" };
      native.recording = this;
      return { status: "success" };
    });
  }
  stop() {
    return this.onLane(async () => {
      if (native.recording === this) native.recording = null;
      return { status: "success" };
    });
  }
  /** One 100 ms buffer from the microphone, if this recorder is recording; `level` 0 is digital silence. */
  feed(level = 0.25) {
    const pcm = new Float32Array(1600).fill(level);
    if (native.recording === this) this.ready?.({ buffer: { sampleRate: 16_000, getChannelData: () => pcm }, numFrames: pcm.length });
  }
}

const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });

/** A player: running from resume() to close(). `recorded` says whether a recorder was already recording when it started. */
export class AudioContext {
  state: "suspended" | "running" | "closed" = "suspended";
  currentTime = 0;
  destination = {};
  recorded = false;
  async resume() {
    this.state = "running";
    this.recorded = native.recording !== null;
    native.player = this;
  }
  async close() {
    this.state = "closed";
    native.finish = null;
    if (native.player === this) native.player = null;
  }
  createGain() {
    return { gain: param(), connect: <T>(n: T) => n };
  }
  createBufferSource() {
    const source = {
      buffer: null as unknown,
      onended: null as (() => void) | null,
      connect: <T>(n: T) => n,
      start(_when: number, offset: number, duration: number) {
        native.parts.push([offset, duration]);
        native.finish = () => {
          native.finish = null;
          source.onended?.();
        };
      },
    };
    return source;
  }
  createOscillator() {
    return { frequency: param(), connect: <T>(n: T) => n, start: () => void native.tones++, stop() {} };
  }
}

export const RecordingNotificationManager = {
  show: async () => {},
  hide: async () => {},
  addEventListener: () => ({ remove() {} }),
};

export async function decodeAudioData(_uri: string, sampleRate: number) {
  if (native.decoded === null) throw new Error("Failed to decode audio data.");
  const pcm = new Float32Array(native.decoded * sampleRate).fill(0.5, 0, native.sounds * sampleRate);
  return { duration: native.decoded, sampleRate, getChannelData: () => pcm };
}
