import { Microphone, Stop } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { onDeviceSpeech } from "./composer-model";

/*
 * Dictation in the composer: the browser's own speech recognition, run ON THE DEVICE
 * (`processLocally`), so no audio goes anywhere; only the typed-out words land in the box, to be
 * read and sent by the person. Offered only when the browser can do that and `ai.dictation` is on
 * for the person (the caller checks both); otherwise nothing is shown.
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
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export const dictationSupported = () => typeof window !== "undefined" && onDeviceSpeech(window);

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
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  useEffect(() => () => rec.current?.stop(), []);

  const toggle = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const w = window as unknown as Record<string, new () => Recognition>;
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.lang = lang;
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
    r.onerror = () => notify.danger(t("console.assistant.dictation.failed"));
    r.onend = () => setListening(false);
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      notify.danger(t("console.assistant.dictation.failed"));
    }
  };

  const Icon = listening ? Stop : Microphone;
  return (
    <Button
      isIconOnly
      aria-label={t(
        listening ? "console.assistant.dictation.stop" : "console.assistant.dictation.start",
      )}
      aria-pressed={listening}
      className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
      data-testid="assistant-dictation"
      isDisabled={isDisabled}
      size="sm"
      variant={listening ? "secondary" : "ghost"}
      onPress={toggle}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}
