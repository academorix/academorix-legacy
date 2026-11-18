import type { ExpoSpeechRecognitionModule } from "expo-speech-recognition";

import type { DictationEngine } from "./dictation";

/*
 * The real dictation engine: `expo-speech-recognition` with on-device recognition only. The native
 * module loads lazily, so an app build without it (an older dev client) simply has no mic. Only
 * transcripts (strings) leave this file; no audio is persisted (`recordingOptions.persist: false`).
 */

type SpeechModule = typeof ExpoSpeechRecognitionModule;

let loaded: Promise<SpeechModule | null> | null = null;

const load = (): Promise<SpeechModule | null> =>
  (loaded ??= import("expo-speech-recognition")
    .then((m) => m.ExpoSpeechRecognitionModule ?? null)
    .catch(() => null));

let subscriptions: { remove(): void }[] = [];
const clear = () => {
  for (const s of subscriptions) s.remove();
  subscriptions = [];
};

export const speechEngine: DictationEngine = {
  async supported() {
    const m = await load();
    if (!m) return false;
    try {
      return m.isRecognitionAvailable() && m.supportsOnDeviceRecognition();
    } catch {
      return false;
    }
  },
  async permit() {
    const m = await load();
    if (!m) return false;
    try {
      return (await m.requestPermissionsAsync()).granted;
    } catch {
      return false;
    }
  },
  start(options, on) {
    void load().then((m) => {
      if (!m) return on.error();
      clear();
      subscriptions = [
        m.addListener("result", (e) => on.text(e.results[0]?.transcript ?? "", e.isFinal)),
        m.addListener("end", () => {
          clear();
          on.end();
        }),
        m.addListener("error", () => {
          clear();
          on.error();
        }),
      ];
      try {
        m.start(options);
      } catch {
        clear();
        on.error();
      }
    });
  },
  stop() {
    void load().then((m) => m?.stop());
  },
};
