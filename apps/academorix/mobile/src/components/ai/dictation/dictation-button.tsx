import { useAssistantAvailability, useSidekickSettings } from "@academorix/api/react";
import { Button } from "heroui-native";
import { Mic, MicOff } from "lucide-react-native";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import {
  createDictation,
  dictationShown,
  type DictationEngine,
  type DictationState,
} from "./dictation";
import { speechEngine } from "./speech-engine";

/*
 * The composer's mic (plan ai-full-scope §4): shown only while the server says `features.dictation`
 * (`ai.dictation`), the person kept Dictation on in the Sidekick settings, and this device can
 * recognise speech on the device. Speech becomes text on the phone; only that text is put in the
 * composer, and it is sent only when the person presses Send. Start and stop are announced.
 */

/** Whether the mic may show: the flag (server), the person's setting and on-device support. */
export function useDictationAvailable(engine: DictationEngine = speechEngine): boolean {
  const availability = useAssistantAvailability();
  const on = availability.data?.features?.dictation === true;
  const settings = useSidekickSettings(on && availability.data?.features?.settings === true);
  const person = settings.data?.dictation ?? null;
  const [device, setDevice] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void engine.supported().then((ok) => live && setDevice(ok));
    return () => {
      live = false;
    };
  }, [on, engine]);
  return dictationShown({ flag: on, person, device });
}

export function DictationButton({
  text,
  onText,
  isDisabled,
  engine = speechEngine,
}: {
  /** The composer's current text (dictation is added after it). */
  text: string;
  onText: (text: string) => void;
  isDisabled?: boolean;
  engine?: DictationEngine;
}) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<DictationState>("idle");
  const textRef = useRef(text);
  const onTextRef = useRef(onText);
  const tRef = useRef(t);
  // The latest values, kept for the engine's callbacks and the press handler (set at commit).
  useLayoutEffect(() => {
    textRef.current = text;
    onTextRef.current = onText;
    tRef.current = t;
  });
  const session = useMemo(
    () =>
      // oxlint-disable-next-line react/refs -- the dictation session's callbacks read the latest refs when speech arrives, never while rendering
      createDictation(engine, {
        onText: (next) => onTextRef.current(next),
        onState: (s) => {
          setState(s);
          const key =
            s === "listening"
              ? "mobile.ai.dictation.started"
              : s === "denied"
                ? "mobile.ai.dictation.denied"
                : s === "failed"
                  ? "mobile.ai.dictation.failed"
                  : "mobile.ai.dictation.stopped";
          AccessibilityInfo.announceForAccessibility(tRef.current(key));
        },
      }),
    // A new session only when the engine changes; the latest callbacks are read through refs.
    [engine],
  );
  useEffect(() => () => session.stop(), [session]);

  const listening = state === "listening";
  return (
    <Button
      isIconOnly
      variant={listening ? "primary" : "secondary"}
      isDisabled={isDisabled}
      accessibilityLabel={t(listening ? "mobile.ai.dictation.stop" : "mobile.ai.dictation.start")}
      accessibilityState={{ selected: listening }}
      accessibilityHint={t("mobile.ai.dictation.hint")}
      testID="ai-dictation"
      onPress={() => {
        void Haptics.selectionAsync();
        if (listening) session.stop();
        else void session.start(textRef.current, locale);
      }}
    >
      <Icon as={listening ? MicOff : Mic} size={18} />
    </Button>
  );
}
