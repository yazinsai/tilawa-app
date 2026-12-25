# Building on the SDK: known issues

Everything the app works around in `@tilawa/core` 3.0.0 and `onnxruntime-react-native` 1.24.3, on Expo SDK 58 and React Native 0.88. Nothing patches `node_modules`: each fix lives in app code or in the config plugin.

| # | Issue | Where the app handles it |
|---|---|---|
| 1 | A passage's opening words can stay `ambiguous` | `src/recite/events.ts` |
| 2 | Hermes has no `crypto.randomUUID` | `src/recite/crypto.ts` |
| 3 | The `onnxruntime-c` pod archive is gone from its host | `plugins/onnxruntime-c.rb` |
| 4 | `onnxruntime-react-native` doesn't compile on React Native 0.88 (iOS) | `plugins/ort-rn-compat.h` |
| 5 | `onnxruntime-react-native` doesn't build on Gradle 9 (Android) | `plugins/with-ort.js` |
| 6 | Expo autolinking skips `onnxruntime-react-native` (Android) | `plugins/with-ort.js` |
| 7 | iOS crashes on a JS reload once the engine has loaded | `plugins/ort-rn-compat.h` |
| 8 | The SDK's recorder covers one session, a recitation can span several | `src/recite/tape.ts` |
| 9 | A retry of a confirmed mistake gets no verdict | `src/recite/state.ts` (`retried`) |
| 10 | Starting on the next surah raises mistakes on the declared one | `src/recite/take.ts` |
| 11 | Pronunciation Mode flags some correct words | Shown as hints; Easy turns it off (`src/recite/pronunciation.ts`) |
| 12 | Opening the model crashes some 32-bit ARM phones (Android) | `plugins/ort-rn-compat.h` |
| 13 | A horizontal `inverted` list freezes the app on Android 13 | `src/reader/PageView.tsx` (`HALF_TURN`) |

## 1. A passage's opening words can stay `ambiguous`

`startMemorization` keeps the first words `ambiguous` when the same words occur elsewhere in the Quran. With Alafasy's Al-Baqarah 1–5, the first `locked` position is 2:2:1, 7.8 s in. The app counts an ambiguous position as real while its best candidate is within the first 16 words of the declared passage. Further in, an ambiguous candidate is only a guess, so it is ignored.

## 2. Hermes has no `crypto.randomUUID`

Report ids need it. `src/recite/crypto.ts` fills in the missing WebCrypto pieces from `expo-crypto`. The SDK itself doesn't need the shim.

## 3. The `onnxruntime-c` pod archive is gone from its host

The pod downloads from `download.onnxruntime.ai`, which returned 404 for every version we tried (last checked 30 November 2026). `plugins/onnxruntime-c.rb` downloads the unmodified upstream 1.24.3 archive from the first mirror that serves the sha256 pinned in `plugins/onnxruntime-c.podspec.json`, and caches it in `~/Library/Caches/tilawa/` (set `TILAWA_ORT_CACHE` to move it). If no mirror matches the pin, `pod install` stops and says what to do.

## 4. `onnxruntime-react-native` doesn't compile on React Native 0.88 (iOS)

`OnnxruntimeModule.mm` casts to `RCTCxxBridge`, which 0.88 no longer declares. `plugins/ort-rn-compat.h` declares it, and the config plugin includes that header in this one pod.

## 5. `onnxruntime-react-native` doesn't build on Gradle 9 (Android)

Its `build.gradle` uses `VersionNumber`, which Gradle 9 removed from the default imports, and it resolves ONNX Runtime at `latest.integration`. The config plugin supplies the class and pins ONNX Runtime to 1.24.3, the version iOS uses.

## 6. Expo autolinking skips `onnxruntime-react-native` (Android)

Importing it throws `Cannot read property 'install' of null`. The package ships an old `unimodule.json`, so Expo treats it as an Expo module and never registers it. The config plugin adds `OnnxruntimePackage` to `MainApplication`.

## 7. iOS crashes on a JS reload once the engine has loaded

The native module frees its JavaScript objects after the runtime is gone. The app reloads when the interface language changes direction, so this matters in release builds too. `plugins/ort-rn-compat.h` frees them in `invalidate`, while the runtime is still alive.

## 8. The SDK's recorder covers one session

`createRecorder` keeps one session's audio. A recitation here can roll from one surah into the next, which is several sessions. `src/recite/tape.ts` keeps the last five minutes across sessions, in memory, and cuts report clips from that.

## 9. A retry of a confirmed mistake gets no verdict

When a reader goes back and repeats a word the checker confirmed as wrong, no new checker event arrives. Teacher mode reads the tracker instead: a step back to the word, then a walk two words past it, counts as a right retry.

## 10. Starting on the next surah raises mistakes on the declared one

Declare Al-Kāfirūn (109:1–6), recite An-Naṣr (110:1–3), and the checker reports mistakes on 109 before the tracker locks on 110. So the app shows no finding before the first lock. A lock on the declared passage lets the held ones through. A lock anywhere else drops them and starts a new session at the locked āyah, with the last 15 seconds of audio, so the opening words count as said.

## 11. Pronunciation Mode flags some correct words

Four clean clips by one professional reciter (193 words) raised 4 notes at this app's default level, Normal, and 8 with every check on (Node, lite model, 21 December 2026). That is a small sample, but treat the notes as practice hints and never as a grade. Memorization checks raised no mistakes on the same clips.

## 12. Opening the model crashes some 32-bit ARM phones

ONNX Runtime's `CommonSubexpressionElimination` hashes a small tensor attribute with `*reinterpret_cast<const int64_t*>(raw_data)`, and that data often sits at an odd address. On 32-bit ARM the read needs alignment. Some phones' kernels repair it; the others kill the app with SIGBUS (`BUS_ADRALN`) every time the engine loads. `plugins/ort-rn-compat.h` turns that one optimizer off on 32-bit ARM through `optimization.disable_specified_optimizers`. Checked on 25 December 2026 with the real armeabi-v7a library and the v6 lite model under `qemu-arm`: it crashes without the switch, and loads and runs with it.

## 13. A horizontal `inverted` list freezes the app on Android 13

This one is React Native's. It mirrors the list with `scaleX: -1`, which its Android transform code sets as a 180° turn about the X axis, and that leaves a perspective matrix on the text. Android 13 can never match such text in its glyph cache (`GrTextBlob::Key::operator==` returns false for perspective), so it can't remove it either: the cache grows with every frame until drawing blocks the app. React Native uses `scale: -1` for vertical lists for this reason, but not for horizontal ones. The pager sets it itself.
