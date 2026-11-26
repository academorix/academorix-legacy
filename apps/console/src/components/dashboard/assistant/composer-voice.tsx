import { assistantLocale, type AssistantLocale } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Microphone, Stop } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import {
  dictationProblem,
  onDeviceSpeech,
  onDeviceSpeechPacks,
  speechLang,
  speechOptions,
  speechPlan,
  type DictationProblem,
} from "./composer-model";

/*
 * Dictation in the composer: the browser's own speech recognition, run ON THE DEVICE
 * (`processLocally`), so no audio goes anywhere; only the typed-out words land in the box, to be
 * read and sent by the person. Offered only when the browser can do that and `ai.dictation` is on
 * for the person (the caller checks both); otherwise nothing is shown.
 *
 * On-device recognition needs the language's pack (ACA-2435). Where the browser can check for it
 * (`SpeechRecognition.available`), the button hides when the device can't do the language, and a
 * press first fetches a missing pack (`install`, on the device too) with a "Downloading speech for
 * <language>…" state, then says the language is ready; the next press listens. The language is a
 * regional tag (`speechLang`). A browser without that check keeps the plain path.
 */

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  /** The error event's `error` is a code such as "not-allowed" or "no-speech". */
  addEventListener(type: "error", listener: (e: { error?: unknown }) => void): void;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export const dictationSupported = () => typeof window !== "undefined" && onDeviceSpeech(window);

const LANGUAGE_KEY: Record<AssistantLocale, AcademorixMessageKey> = {
  en: "console.assistant.settings.language.en",
  ar: "console.assistant.settings.language.ar",
  ru: "console.assistant.settings.language.ru",
};

const PROBLEM_KEY: Record<DictationProblem, AcademorixMessageKey> = {
  blocked: "console.assistant.dictation.blocked",
  language: "console.assistant.dictation.language",
  noSpeech: "console.assistant.dictation.noSpeech",
  failed: "console.assistant.dictation.failed",
};

type Phase = "idle" | "downloading" | "listening";

export function DictationButton({
  lang,
  isDisabled,
  onText,
}: {
  lang: string;
  isDisabled?: boolean;
  onText: (text: string) => void;
}) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("idle");
  const [hidden, setHidden] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const live = useRef(true);
  const language = t(LANGUAGE_KEY[assistantLocale(lang)]);
  // Language packs are regional: "en-GB" from the browser's list, else "en-US" / "ar-AE" / "ru-RU".
  const tag = speechLang(lang, typeof navigator === "undefined" ? [] : navigator.languages);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      rec.current?.stop();
    };
  }, []);

  // Hide the button when this device can't recognise the language on the device at all.
  useEffect(() => {
    const packs = onDeviceSpeechPacks(window);
    if (!packs) return;
    let current = true;
    packs.available(speechOptions(tag)).then(
      (answer) => {
        if (current) setHidden(speechPlan(answer, true) === "hide");
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [tag]);

  const tell = (problem: DictationProblem | null) => {
    if (problem) notify.danger(t(PROBLEM_KEY[problem], { language }));
  };

  const listen = () => {
    const w = window as unknown as Record<string, new () => Recognition>;
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.lang = tag;
    r.continuous = false;
    r.interimResults = false;
    r.processLocally = true;
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .filter((x) => x.isFinal)
        .map((x) => x[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (said) onText(said);
    };
    r.addEventListener("error", (e) => tell(dictationProblem(e?.error)));
    r.onend = () => {
      if (live.current) setPhase("idle");
    };
    rec.current = r;
    try {
      r.start();
      setPhase("listening");
    } catch {
      tell("failed");
    }
  };

  const press = async () => {
    if (phase === "listening") {
      rec.current?.stop();
      return;
    }
    if (phase === "downloading") return;
    const packs = onDeviceSpeechPacks(window);
    if (packs) {
      const options = speechOptions(tag);
      // A failed check keeps today's path (start, and the error says why).
      const answer = await packs.available(options).catch(() => undefined);
      if (!live.current) return;
      const plan = speechPlan(answer, !!packs.install);
      if (plan === "hide") {
        setHidden(true);
        tell("language");
        return;
      }
      if (plan === "install" && packs.install) {
        setPhase("downloading");
        notify.info(t("console.assistant.dictation.downloading", { language }));
        const ok = await packs.install(options).then(
          (r) => r !== false,
          () => false,
        );
        if (!live.current) return;
        setPhase("idle");
        // Never listen by itself after a download: the person presses the microphone again.
        if (ok) notify.success(t("console.assistant.dictation.ready", { language }));
        else tell("failed");
        return;
      }
    }
    listen();
  };

  if (hidden) return null;
  const listening = phase === "listening";
  const downloading = phase === "downloading";
  const Icon = listening ? Stop : Microphone;
  return (
    <Button
      isIconOnly
      aria-busy={downloading || undefined}
      aria-label={
        downloading
          ? t("console.assistant.dictation.downloading", { language })
          : t(listening ? "console.assistant.dictation.stop" : "console.assistant.dictation.start")
      }
      aria-pressed={listening}
      className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
      data-testid="assistant-dictation"
      isDisabled={isDisabled}
      isPending={downloading}
      size="sm"
      variant={listening ? "secondary" : "ghost"}
      onPress={() => void press()}
    >
      {downloading ? <Spinner aria-hidden size="sm" /> : <Icon aria-hidden className="size-4" />}
    </Button>
  );
}
