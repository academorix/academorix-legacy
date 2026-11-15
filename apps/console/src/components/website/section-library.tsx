import type { PictogramName } from "@academorix/brand/pictograms";
import type { SiteSectionKindV2 } from "@academorix/domain";
import { Button, Modal } from "@heroui/react";

import { Pictogram } from "@/components/dashboard/pictogram";
import { useT } from "@/lib/i18n";

import { LIBRARY_GROUPS } from "./website-model";

/*
 * The section library (plan §3, ui.md §5d): one card per section kind that exists, never a
 * "coming soon", grouped "Text and images" and "From your academy". Choosing one adds it after
 * the selected section (or at the end of the page) and selects it.
 */

/** The brand pictogram each kind wears (decorative; the name says what it is). */
export const KIND_PICTOGRAM: Record<SiteSectionKindV2, PictogramName> = {
  hero: "programme-elite",
  text: "report",
  features: "class",
  numbers: "attendance",
  faq: "message",
  cta: "next",
  contact: "venue",
  events: "session",
  programmes: "programme-team",
  schedule: "schedule",
  trials: "athlete",
  fees: "payment",
  branches: "venue",
  gallery: "report",
  quotes: "guardian",
  coaches: "coach",
};

export function SectionLibrary({
  isOpen,
  onOpenChange,
  onChoose,
  isFull,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (kind: SiteSectionKindV2) => void;
  /** The page has the most sections it may have. */
  isFull: boolean;
}) {
  const t = useT();
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={t("console.website.library.title")}>
          <Modal.Header>
            <h3 className="type-body-lg font-semibold">{t("console.website.library.title")}</h3>
          </Modal.Header>
          <Modal.Body className="grid gap-5">
            {isFull ? (
              <p className="type-small text-muted">{t("console.website.library.full")}</p>
            ) : null}
            {LIBRARY_GROUPS.map((g) => (
              <section key={g.id} aria-labelledby={`library-${g.id}`} className="grid gap-2">
                <h4 className="type-small font-semibold" id={`library-${g.id}`}>
                  {t.dynamic(`console.website.library.group.${g.id}`, g.id)}
                </h4>
                {g.id === "live" ? (
                  <p className="type-small text-muted">{t("console.website.library.liveHelp")}</p>
                ) : null}
                <ul className="grid gap-2 sm:grid-cols-2">
                  {g.kinds.map((kind) => (
                    <li key={kind}>
                      <button
                        className="flex w-full items-start gap-3 rounded-lg border border-separator bg-surface p-3 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isFull}
                        type="button"
                        onClick={() => {
                          onChoose(kind);
                          onOpenChange(false);
                        }}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-secondary text-mark">
                          <Pictogram name={KIND_PICTOGRAM[kind]} size={20} />
                        </span>
                        <span className="min-w-0">
                          <span className="type-small block font-semibold">
                            {t.dynamic(`console.website.kind.${kind}`, kind)}
                          </span>
                          <span className="type-small block text-muted">
                            {t.dynamic(`console.website.kindHelp.${kind}`, "")}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </Modal.Body>
          <Modal.Footer>
            <Button size="sm" variant="secondary" onPress={() => onOpenChange(false)}>
              {t("console.drawer.cancel")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
