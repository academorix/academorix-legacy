import {
  CHANGELOG_PATH,
  RELEASE_NOTES,
  WHATS_NEW_ID,
  latestRelease,
  mergePlatformReleases,
  slideWords,
  whatsNewDue,
  type ReleaseNote,
} from "@academorix/domain";
import { useFlag, usePlatformGuides, useWhatsNewNotes } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowUpRightFromSquare, ChevronRight } from "@gravity-ui/icons";
import { Button, Chip, Modal } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { Pictogram } from "@/components/dashboard/pictogram";
import { useI18n } from "@/components/i18n/i18n";
import {
  releaseDay,
  whatsNewAction,
  whatsNewCount,
  whatsNewPictogram,
} from "@/functions/help-shell.function";
import { landingUrl } from "@/functions/landing.function";
import { readWhatsNewNotes, type WhatsNewEntry } from "@/functions/whats-new-notes.function";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

import { modalOverlayOpen } from "./overlay-open";

/** Any open drawer, sheet or modal (the Assistant included) holds it back (ACA-2188). */
const blocked = () => modalOverlayOpen();

/*
 * "What's new" (row 15.49; board "Panels", ACA-3739): once per release, a dialog with the release's
 * console highlights from the changelog. Mounted once in the old shell, inside the StoryProvider; it
 * waits until no other dialog (a section story included) is open, and any way out records it as seen
 * in the person's Tours Key, so it does not come back on another device. The help panel's foot opens
 * the same dialog on demand in either shell (`WhatsNewOnDemand`). The list is the Studio's "What's
 * new" notes when `GET /support/whats-new` serves any (ACA-757, `readWhatsNewNotes`), and the
 * release's built-in highlights on an error, while it loads or when it answers empty.
 *
 * Each item has a pictogram tile, a "New" chip and, when it has somewhere to go, an action link
 * ("Show me", "Try it"); the header shows the version and the release day; the foot is "All
 * changes" (the changelog) and "Got it".
 */

/** The release notes, what is due for this person and the newest release (shared by the host, the panel and on demand). */
export function useConsoleWhatsNew() {
  const { locale } = useI18n();
  // Same rollout switch as the stories, on both surfaces.
  const enabled = useFlag("walkthroughs");
  const { ready, seen, markSeen, accountCreatedAt } = useConsoleTours();
  // The release notes Ops manages laid over the code's (`/assistant/guides/platform`; an error leaves the code's).
  const platform = usePlatformGuides("console", enabled);
  const platformTours = platform.data?.tours;
  const notes = useMemo(
    () => mergePlatformReleases(RELEASE_NOTES, platformTours, { app: "console", locale }),
    [platformTours, locale],
  );
  // A release that shipped before the account was made is not news (ACA-2229).
  const due = ready ? whatsNewDue("console", seen, accountCreatedAt, notes) : null;
  const latest = useMemo(() => latestRelease("console", notes), [notes]);
  return {
    enabled,
    ready,
    due,
    latest,
    /** The count beside the help panel's "What's new": the due release's highlights. */
    count: whatsNewCount(due),
    markSeen: (note: ReleaseNote) => void markSeen(WHATS_NEW_ID, note.release, "completed"),
  };
}

export function WhatsNewHost() {
  const { locale } = useI18n();
  const { enabled, ready, due, markSeen } = useConsoleWhatsNew();
  const [note, setNote] = useState<ReleaseNote | null>(null);
  // The Studio's notes read ahead, so the dialog opens with them (the dialog's own read shares the cache).
  useWhatsNewNotes({ locale }, { enabled: enabled && ready });

  useEffect(() => {
    if (!enabled || !ready || note || !due) return;
    // After a first-visit story has had its chance (it opens at 900 ms).
    const timer = window.setTimeout(() => {
      if (!blocked()) setNote(due);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [enabled, ready, due, note]);

  if (!note) return null;
  return (
    <WhatsNewDialog
      note={note}
      onClose={() => {
        setNote(null);
        markSeen(note);
      }}
    />
  );
}

/** The help panel's "What's new": the newest release, seen or not; closing records it as seen. */
export function WhatsNewOnDemand({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { latest, markSeen } = useConsoleWhatsNew();
  if (!isOpen || !latest) return null;
  return (
    <WhatsNewDialog
      note={latest}
      onClose={() => {
        onClose();
        markSeen(latest);
      }}
    />
  );
}

const ACTION_KEYS = {
  show: "console.helpShell.whatsNew.showMe",
  try: "console.helpShell.whatsNew.tryIt",
} as const;

function WhatsNewDialog({ note, onClose }: { note: ReleaseNote; onClose: () => void }) {
  const { t, locale } = useI18n();
  const enabled = useFlag("walkthroughs");
  // The Studio's notes (empty while `console.content.sanity` is off).
  const served = useWhatsNewNotes({ locale }, { enabled }).data;
  const key = (k: string) => k as AcademorixMessageKey;
  const builtIn: WhatsNewEntry[] = note.items.console.map((i) => {
    const words = slideWords(i, (k) => t(key(k)));
    return { key: `${i.title}|${words.title}`, title: words.title, body: words.body, href: null };
  });
  const entries = readWhatsNewNotes(builtIn, served);

  return (
    <Modal.Backdrop isOpen onOpenChange={(open) => !open && onClose()}>
      <Modal.Container size="md">
        <Modal.Dialog data-testid="whats-new-dialog">
          <Modal.Header className="flex-col items-start gap-1">
            <Modal.Heading className="type-title type-h3">{t("whatsNew.title")}</Modal.Heading>
            <p className="type-small text-muted" data-testid="whats-new-release">
              {t("console.helpShell.whatsNew.dated", {
                version: note.version,
                date: releaseDay(note.date, locale),
              })}
            </p>
          </Modal.Header>
          <Modal.Body>
            <ul className="flex flex-col gap-4">
              {entries.map((e) => {
                const action = whatsNewAction(e);
                return (
                  <li key={e.key} className="flex items-start gap-3" data-testid="whats-new-item">
                    <span
                      aria-hidden
                      className="grid size-11 shrink-0 place-items-center rounded-surface bg-accent-soft text-accent-soft-foreground"
                    >
                      <Pictogram name={whatsNewPictogram(e)} size={24} />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold" dir="auto">
                          {e.title}
                        </h3>
                        <Chip color="accent" size="sm" variant="soft">
                          <Chip.Label>{t("console.helpShell.whatsNew.newChip")}</Chip.Label>
                        </Chip>
                      </div>
                      <p className="text-muted" dir="auto">
                        {e.body}
                      </p>
                      {action ? (
                        action.external ? (
                          <a
                            className="type-small inline-flex min-h-11 items-center gap-1 font-semibold text-link underline-offset-4 hover:underline sm:min-h-8"
                            href={action.href}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            {t(ACTION_KEYS[action.kind])}
                            <ArrowUpRightFromSquare
                              aria-hidden
                              className="size-3.5 rtl:-scale-x-100"
                            />
                          </a>
                        ) : (
                          <Link
                            className="type-small inline-flex min-h-11 items-center gap-1 font-semibold text-link underline-offset-4 hover:underline sm:min-h-8"
                            to={action.to}
                            onClick={onClose}
                          >
                            {t(ACTION_KEYS[action.kind])}
                            <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
                          </Link>
                        )
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Modal.Body>
          <Modal.Footer className="flex-wrap justify-between gap-2">
            <a
              className="type-small self-center underline underline-offset-2"
              data-testid="whats-new-all-changes"
              href={landingUrl(
                `${locale === "ar" || locale === "ru" ? `/${locale}` : ""}${CHANGELOG_PATH}`,
              )}
              rel="noopener"
              target="_blank"
            >
              {t("console.helpShell.whatsNew.allChanges")}
            </a>
            <Button size="sm" variant="primary" onPress={onClose}>
              {t("whatsNew.done")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
