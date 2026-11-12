/*
 * Dictation in the AI composer (plan ai-full-scope §4, `ai.dictation`): on-device speech to text
 * only. The speech engine runs on the phone (`requiresOnDeviceRecognition`); no audio is ever
 * recorded to a file or sent anywhere, and what reaches the composer — and so the server, when
 * the person presses Send — is text only. On a device that can't recognise speech on the device,
 * the mic is hidden. Pure: the engine is injected (speech-engine.ts is the real one), so the
 * controller is tested without a phone.
 */

/** What starting recognition asks the engine for: on device only, no audio kept. */
export interface DictationStartOptions {
  lang: string;
  interimResults: boolean;
  /** Never the network recogniser: the device can do it, or there is no mic. */
  requiresOnDeviceRecognition: true;
  addsPunctuation: boolean;
  /** No audio file is written. */
  recordingOptions: { persist: false };
}

export interface DictationEngine {
  /** The device can recognise speech on the device (else the mic is hidden). */
  supported(): Promise<boolean>;
  /** Ask for the microphone / speech permission; false = refused. */
  permit(): Promise<boolean>;
  start(
    options: DictationStartOptions,
    on: { text: (text: string, final: boolean) => void; end: () => void; error: () => void },
  ): void;
  stop(): void;
}

export type DictationState = "idle" | "listening" | "denied" | "failed";

/**
 * Whether the composer shows the mic: `ai.dictation` on (the server's availability answer), the
 * person kept Dictation on, and the device recognises speech on the device. Any one off: no mic.
 */
export const dictationShown = (o: { flag: boolean; person: boolean | null; device: boolean }) =>
  o.flag && o.person !== false && o.device;

/** The locale the engine listens in (the app's language). */
export const dictationLang = (locale: string): string =>
  locale.startsWith("ar") ? "ar-AE" : locale.startsWith("ru") ? "ru-RU" : "en-US";

export const dictationOptions = (locale: string): DictationStartOptions => ({
  lang: dictationLang(locale),
  interimResults: true,
  requiresOnDeviceRecognition: true,
  addsPunctuation: true,
  recordingOptions: { persist: false },
});

/** Joins dictated words onto what the person already typed. */
export const appendDictation = (typed: string, said: string): string => {
  const words = said.trim();
  if (!words) return typed;
  const base = typed.replace(/\s+$/, "");
  return base ? `${base} ${words}` : words;
};

/**
 * One dictation session: start → text updates (strings only) → stop / end. `onText` receives the
 * composer's whole new text; `onState` the session state (the button announces start / stop).
 */
export function createDictation(
  engine: DictationEngine,
  hooks: { onText: (text: string) => void; onState: (s: DictationState) => void },
) {
  let base = "";
  let listening = false;
  const finish = (s: DictationState) => {
    listening = false;
    hooks.onState(s);
  };
  return {
    get listening() {
      return listening;
    },
    async start(typed: string, locale: string): Promise<void> {
      if (listening) return;
      if (!(await engine.supported())) return finish("failed");
      if (!(await engine.permit())) return finish("denied");
      base = typed;
      listening = true;
      hooks.onState("listening");
      engine.start(dictationOptions(locale), {
        text: (said, final) => {
          if (typeof said !== "string") return;
          const next = appendDictation(base, said);
          hooks.onText(next);
          if (final) base = next;
        },
        end: () => finish("idle"),
        error: () => finish("failed"),
      });
    },
    stop(): void {
      if (!listening) return;
      engine.stop();
      finish("idle");
    },
  };
}
