import {
  CHANGELOG_PATH,
  RELEASE_NOTES,
  WHATS_NEW_ID,
  mergePlatformReleases,
  slideWords,
  whatsNewDue,
  type ReleaseNote,
} from "@academorix/domain";
import { useFlag, usePlatformGuides } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button, Modal } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

import { modalOverlayOpen } from "./overlay-open";

/** Any open drawer, sheet or modal (the Assistant included) holds it back (ACA-2188). */
const blocked = () => modalOverlayOpen();

/*
 * "What's new" (row 15.49): once per release, a dialog with the release's console highlights
 * from the changelog. Mounted once in the shell, inside the StoryProvider; it waits until no
 * other dialog (a section story included) is open, and any way out records it as seen in the
 * person's Tours Key, so it does not come back on another device.
 */
export function WhatsNewHost() {
  const { t, locale } = useI18n();
  // Same rollout switch as the stories, on both surfaces.
  const enabled = useFlag("walkthroughs");
  const { ready, seen, markSeen, accountCreatedAt } = useConsoleTours();
  const [note, setNote] = useState<ReleaseNote | null>(null);
  // The release notes Ops manages laid over the code's (`/assistant/guides/platform`; an error leaves the code's).
  const platform = usePlatformGuides("console", enabled);
  const platformTours = platform.data?.tours;
  const notes = useMemo(
    () => mergePlatformReleases(RELEASE_NOTES, platformTours, { app: "console", locale }),
    [platformTours, locale],
  );

  useEffect(() => {
    if (!enabled || !ready || note) return;
    // A release that shipped before the account was made is not news (ACA-2229).
    const due = whatsNewDue("console", seen, accountCreatedAt, notes);
    if (!due) return;
    // After a first-visit story has had its chance (it opens at 900 ms).
    const timer = window.setTimeout(() => {
      if (!blocked()) setNote(due);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [enabled, ready, seen, accountCreatedAt, note, notes]);

  if (!note) return null;
  const close = () => {
    setNote(null);
    void markSeen(WHATS_NEW_ID, note.release, "completed");
  };
  const key = (k: string) => k as AcademorixMessageKey;

  return (
    <Modal.Backdrop isOpen onOpenChange={(open) => !open && close()}>
      <Modal.Container size="md">
        <Modal.Dialog data-testid="whats-new-dialog">
          <Modal.Header className="flex-col items-start gap-1">
            <Modal.Heading className="type-title type-h3">{t("whatsNew.title")}</Modal.Heading>
            <p className="type-small text-muted">
              {t("whatsNew.subtitle", { version: note.version })}
            </p>
          </Modal.Header>
          <Modal.Body>
            <ul className="flex flex-col gap-4">
              {note.items.console.map((i) => {
                const words = slideWords(i, (k) => t(key(k)));
                return (
                  <li key={`${i.title}|${words.title}`} className="space-y-1">
                    <h3 className="font-semibold">{words.title}</h3>
                    <p className="text-muted">{words.body}</p>
                  </li>
                );
              })}
            </ul>
          </Modal.Body>
          <Modal.Footer className="flex-wrap justify-between gap-2">
            <a
              className="type-small self-center underline underline-offset-2"
              href={landingUrl(
                `${locale === "ar" || locale === "ru" ? `/${locale}` : ""}${CHANGELOG_PATH}`,
              )}
              rel="noopener"
              target="_blank"
            >
              {t("whatsNew.changelog")}
            </a>
            <Button size="sm" variant="primary" onPress={close}>
              {t("whatsNew.done")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
