import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Microphone, Stop } from "@gravity-ui/icons";
import { Button, Spinner, Tooltip } from "@heroui/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { notify } from "@/components/platform/notify";
import { useOptionalConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";

import {
  dictationChoices,
  dictationProblem,
  dictationTag,
  micState,
  onDeviceRecognition,
  onDeviceSpeech,
  prefetchTags,
  speechLang,
  speechLanguageName,
  readDictationSide,
  writeDictationSide,
  type DictationProblem,
  type DictationSide,
  type DictationSideStore,
  type PackStatus,
  type SpeechPacks,
  type SpeechRecognitionLike,
} from "./composer-model";
import { sharedSpeechPacks } from "./dictation-jobs";

/*
 * Dictation in the composer: the browser's own speech recognition, run ON THE DEVICE
 * (`processLocally`), so no audio goes anywhere; only the typed-out words land in the box, to be
 * read and sent by the person. Offered only when the browser can do that and `ai.dictation` is on
 * for the person (the caller checks both); otherwise nothing is shown. There is no cloud path.
 *
 * On-device recognition needs the language's pack (ACA-2435). When the assistant opens,
 * `useSpeechPacks` checks the member's language and, when different, the academy's, and fetches a
 * missing pack quietly (never with Save-Data on, never any other language). A fetch the browser
 * refuses without a user gesture runs on the first click or key press in the assistant. The
 * microphone is normal when its language is ready or can be fetched from a press, a small ring
 * ("Getting dictation ready…") while the pack downloads, and hidden when the device can't
 * recognise the language on the device (Safari and Firefox today: no `processLocally`).
 *
 * When the member's UI language and the academy's are different languages and both packs are on
 * the device, a language chip beside the microphone switches dictation between the two (one pack
 * installed: no chip). The choice is remembered per member on this device (localStorage, keyed
 * by user id; unreadable storage means the UI language).
 *
 * The download is also a background job entry on the jobs surfaces ("Preparing dictation ·
 * Arabic", `dictation-jobs.tsx`), read from the same page-wide `SpeechPacks`: the ring and the
 * entry never disagree, and only a failure toasts (with Retry).
 */

export const dictationSupported = () => typeof window !== "undefined" && onDeviceSpeech(window);

const PROBLEM_KEY: Record<DictationProblem, AcademorixMessageKey> = {
  blocked: "console.assistant.dictation.blocked",
  language: "console.assistant.dictation.language",
  noSpeech: "console.assistant.dictation.noSpeech",
  failed: "console.assistant.dictation.failed",
};

/** Clicks and key presses count as a user gesture; focus alone does not. */
const GESTURES = ["pointerdown", "keydown"] as const;

const browserLanguages = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : navigator.languages;

/** The device's storage for the chip's choice; reaching it may throw, so it is read in the model's try. */
const deviceStorage: DictationSideStore = () => window.localStorage;

/**
 * The assistant's language packs: the page's one `SpeechPacks`, shared by the panel, the
 * microphone and the job entry, so a download carries on when the assistant closes. `root` is
 * the assistant's element, where the first interaction is heard.
 */
export function useSpeechPacks({
  enabled,
  locale,
  academyLocale,
  root,
}: {
  enabled: boolean;
  /** The member's selected UI language. */
  locale: string;
  /** The academy's primary language; null outside an academy. */
  academyLocale: string | null;
  root: () => Element | null;
}): SpeechPacks {
  const packs = sharedSpeechPacks();
  const languages = browserLanguages();
  const tags = prefetchTags(
    speechLang(locale, languages),
    academyLocale ? speechLang(academyLocale, languages) : null,
  );
  const key = tags.join(" ");
  // On open, and again when the member switches language: only languages not seen yet are fetched.
  useEffect(() => {
    if (enabled) void packs.prepare(key.split(" "));
  }, [enabled, key, packs]);
  // On the server (the docked panel's render test) nothing waits: there are no packs there.
  const waiting = useSyncExternalStore(
    packs.subscribe,
    () => key.split(" ").some((tag) => packs.status(tag) === "needsGesture"),
    () => false,
  );
  useEffect(() => {
    const el = enabled && waiting ? root() : null;
    if (!el) return;
    const first = () => void packs.interact();
    for (const type of GESTURES) el.addEventListener(type, first, true);
    return () => {
      for (const type of GESTURES) el.removeEventListener(type, first, true);
    };
  }, [enabled, waiting, packs, root]);
  return packs;
}

export function DictationButton({
  packs,
  locale,
  academyLocale,
  isDisabled,
  onText,
}: {
  packs: SpeechPacks;
  /** The member's selected UI language: dictation listens in it unless the chip picks the academy's. */
  locale: string;
  /** The academy's primary language (the chip's other choice); null outside an academy. */
  academyLocale: string | null;
  isDisabled?: boolean;
  onText: (text: string) => void;
}) {
  const t = useT();
  const { formatLocale } = useI18n();
  const userId = useOptionalConsoleSession()?.me?.user.id ?? null;
  const [listening, setListening] = useState(false);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const live = useRef(true);
  // Language packs are regional: "en-GB" from the browser's list, else a fixed tag ("ar-AE").
  const languages = browserLanguages();
  const uiTag = speechLang(locale, languages);
  const academyTag = academyLocale ? speechLang(academyLocale, languages) : null;
  // The chip shows only while both packs are on the device, read from the same SpeechPacks.
  const chip = useSyncExternalStore(
    packs.subscribe,
    () => dictationChoices(uiTag, academyTag, (x) => packs.status(x)) !== null,
    () => false,
  );
  const choices = chip ? dictationChoices(uiTag, academyTag, (x) => packs.status(x)) : null;
  // The member's choice: picked in this visit, else remembered on the device, else the UI language.
  const [picked, setPicked] = useState<{ userId: string | null; side: DictationSide } | null>(null);
  const side =
    picked && picked.userId === userId ? picked.side : readDictationSide(deviceStorage, userId);
  const tag = dictationTag(uiTag, choices, side);
  const language = speechLanguageName(tag, formatLocale);
  const mic = micState(
    useSyncExternalStore(
      packs.subscribe,
      () => packs.status(tag),
      (): PackStatus => "checking",
    ),
  );

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      rec.current?.stop();
    };
  }, []);

  // Already asked for when the assistant opened; a language checked once is left alone.
  useEffect(() => {
    void packs.prepare([tag]);
  }, [packs, tag]);

  const tell = (problem: DictationProblem | null) => {
    if (problem) notify.danger(t(PROBLEM_KEY[problem], { language }));
  };

  const listen = () => {
    const Recognition = onDeviceRecognition(window);
    if (!Recognition) return;
    const r = new Recognition();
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
      if (live.current) setListening(false);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      tell("failed");
    }
  };

  const press = async () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const status = packs.status(tag);
    if (status === "downloading") return;
    if (status !== "ready") {
      // Never listen by itself after a download: the person presses the microphone again. The
      // job entry says "Dictation ready"; a failure toasts with Retry (DictationJobToasts).
      await packs.fetchNow(tag);
      return;
    }
    listen();
  };

  const switchLanguage = () => {
    const next: DictationSide = side === "academy" ? "ui" : "academy";
    setPicked({ userId, side: next });
    writeDictationSide(deviceStorage, userId, next);
  };

  if (mic !== "ready" && mic !== "downloading") return null;
  const downloading = mic === "downloading";
  const Icon = listening ? Stop : Microphone;
  const label = downloading
    ? t("console.assistant.dictation.preparing")
    : t(listening ? "console.assistant.dictation.stop" : "console.assistant.dictation.start");
  const other = choices ? (tag === choices[0] ? choices[1] : choices[0]) : null;
  const chipLabel = other
    ? t("console.assistant.dictation.languageSwitch", {
        language,
        other: speechLanguageName(other, formatLocale),
      })
    : null;
  return (
    <>
      {chipLabel ? (
        <Tooltip delay={300}>
          <Button
            aria-label={chipLabel}
            className="min-h-11 sm:min-h-8"
            data-testid="assistant-dictation-language"
            isDisabled={isDisabled || listening}
            size="sm"
            variant="ghost"
            onPress={switchLanguage}
          >
            {language}
          </Button>
          <Tooltip.Content>{chipLabel}</Tooltip.Content>
        </Tooltip>
      ) : null}
      <Tooltip delay={300}>
        <Button
          isIconOnly
          aria-busy={downloading || undefined}
          aria-label={label}
          aria-pressed={listening}
          className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
          data-testid="assistant-dictation"
          isDisabled={isDisabled}
          isPending={downloading}
          size="sm"
          variant={listening ? "secondary" : "ghost"}
          onPress={() => void press()}
        >
          {downloading ? (
            <Spinner aria-hidden size="sm" />
          ) : (
            <Icon aria-hidden className="size-4" />
          )}
        </Button>
        <Tooltip.Content>{label}</Tooltip.Content>
      </Tooltip>
    </>
  );
}
