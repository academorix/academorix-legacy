"use client";

/**
 * The icon buttons of the own-WhatsApp hero chat's header (./index, `WaHero`) as controls of the
 * example (ui.md "Frames"; inside the phone's `kit/example-picture` box): back, call and more do
 * nothing here, so a press shows the example note. Each is a React Aria button with every state
 * (`.ld-ex-press`), a 36 px target around the drawn 22 px icon (`.ao-wa-icb`, the row keeps its
 * spacing), and a name in English, Arabic or Russian (the hand-written copy languages; the other
 * twelve read English). LOCAL STATE ONLY: nothing is called or sent.
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { copyLocale, type CopyLocale } from "@/src/functions/i18n/locale.function";

import { useSiteCopyOptional } from "#components/site/site-copy";
import { PicturePress } from "#components/land/kit/example-picture";

type Kind = "back" | "call" | "more";

const NAMES: Record<CopyLocale, Record<Kind, string>> = {
  en: { back: "Back", call: "Call", more: "More" },
  ar: { back: "رجوع", call: "اتصال", more: "المزيد" },
  ru: { back: "Назад", call: "Позвонить", more: "Ещё" },
};

export function ChatIcon({
  kind,
  className,
  children,
}: {
  kind: Kind;
  className?: string;
  /** The drawn icon (aria-hidden). */
  children: ReactNode;
}) {
  const copy = useSiteCopyOptional();
  const names = NAMES[copyLocale(copy?.locale)] ?? NAMES.en;
  return (
    <PicturePress className={cn("ao-wa-icb", className)} label={names[kind]}>
      {children}
    </PicturePress>
  );
}
