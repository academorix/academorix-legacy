/**
 * @file accept-agreement-dialog.tsx
 * @description The single-item acceptance dialog of the Requirements centre (ACA-2585, board
 * section C "Accept"): the kind line and title, then the decision part (`AcceptAgreementPanel`:
 * what it unlocks, the full text link, an unticked box, the typed name, the audit line, Cancel and
 * Accept). One agreement per dialog: the terms and the DPA are never accepted together. The
 * version, language and hash sent are the ones this dialog shows; the server records the member
 * and its own time. An `aborted` answer means the text changed: the page reloads and the dialog
 * starts again, unticked, on the version now in force. Focus moves in and stays inside, Escape,
 * Close and the scrim close it (never while Accept waits), and focus returns to the row. In a
 * language whose translation of these words nobody has signed off, the dialog shows the approved
 * English with the "translation pending review" line (ACA-2987, `pendingReviewLine`).
 */
import { isApiError, type GoLiveAgreement } from "@academorix/api";
import { useAcceptAgreement } from "@academorix/api/react";
import { pendingReviewLine } from "@academorix/i18n";
import { useMarkFallback } from "@academorix/i18n/react";
import { useTenant } from "@academorix/tenancy";
import { ArrowsRotateRight, Xmark } from "@gravity-ui/icons";
import { Button, Modal, Tooltip } from "@heroui/react";

import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { landingUrl } from "@/functions/landing.function";
import { useI18n, useTn } from "@/components/i18n/i18n";

import { formatDateIn } from "../format";
import { AcceptAgreementPanel } from "./accept-agreement-panel";
import { acceptInput, documentFor, documentHref } from "./requirements-centre-model";

/** A requirement's name, from the catalogue. */
export function useRequirementName() {
  const { t } = useI18n();
  return (key: string) => t.dynamic(`console.setup.requirements.centre.key.${key}`, key);
}

/** The dialog: one agreement, opened from its row (or its deep link). */
export function AcceptAgreementDialog({
  agreement,
  onClose,
  onStale,
}: {
  /** The agreement to accept; null = closed. */
  agreement: GoLiveAgreement | null;
  onClose: () => void;
  /** The text changed, or the server's answer about who may accept did: reload the page. */
  onStale: () => void;
}) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const accept = useAcceptAgreement();
  const academy = useTenant().tenant?.name ?? "";
  const nameOf = useRequirementName();
  const busy = accept.isPending;
  const close = (open: boolean) => {
    if (!open && !busy) onClose();
  };

  const run = (a: GoLiveAgreement, signerName: string) => {
    const input = acceptInput(a, documentFor(a, locale), signerName);
    if (!input) {
      onStale();
      return;
    }
    accept.mutate(input, {
      onSuccess: () => {
        notify.success(
          t("console.setup.requirements.centre.accept.done", { agreement: nameOf(a.kind) }),
          {
            description: t("console.setup.requirements.centre.accept.doneBody", {
              version: input.version,
            }),
          },
        );
        onClose();
      },
      onError: (e) => {
        notify.apiError(e);
        // `aborted`: the text changed since the dialog opened; read the version in force again.
        // `permission_denied`: the server no longer lets this person accept; reload its answer.
        if (isApiError(e, "aborted") || isApiError(e, "permission_denied")) onStale();
      },
    });
  };

  const titleKey = agreement?.renewal
    ? "console.setup.requirements.centre.accept.titleAgain"
    : "console.setup.requirements.centre.accept.title";
  const titleValues = agreement ? { agreement: nameOf(agreement.kind) } : undefined;
  // The dialog's name stays plain text (an attribute); the heading draws it marked (ACA-3020).
  const title = agreement ? t(titleKey, titleValues) : "";
  const heading = agreement ? tn(titleKey, titleValues) : "";

  return (
    <Modal.Backdrop isDismissable={!busy} isOpen={agreement !== null} onOpenChange={close}>
      <Modal.Container size="md">
        <Modal.Dialog aria-label={title}>
          <Modal.Header className="flex flex-row items-start gap-3">
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="type-caption text-muted">
                {tn("console.setup.requirements.centre.accept.kind")}
              </span>
              <Modal.Heading className="type-body-lg font-semibold">{heading}</Modal.Heading>
            </span>
            <Tooltip delay={300}>
              <Tooltip.Trigger className="inline-flex">
                <Button
                  isIconOnly
                  aria-keyshortcuts="Escape"
                  aria-label={t("console.setup.requirements.centre.accept.close")}
                  isDisabled={busy}
                  size="sm"
                  variant="ghost"
                  onPress={() => close(false)}
                >
                  <Xmark aria-hidden />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Content>
                {tn("console.setup.requirements.centre.accept.close")}
              </Tooltip.Content>
            </Tooltip>
          </Modal.Header>
          {agreement ? (
            // Keyed by kind and version: a reloaded version starts the decision again, unticked.
            <AgreementPanel
              key={`${agreement.kind}:${agreement.version ?? ""}`}
              academy={academy}
              agreement={agreement}
              busy={busy}
              onAccept={(name) => run(agreement, name)}
              onCancel={() => close(false)}
            />
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** The panel with this agreement's words, link and renewal notice. */
function AgreementPanel({
  agreement,
  academy,
  busy,
  onAccept,
  onCancel,
}: {
  agreement: GoLiveAgreement;
  academy: string;
  busy: boolean;
  onAccept: (signerName: string) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const mark = useMarkFallback();
  const name = useRequirementName()(agreement.kind);
  const version = agreement.version ?? "";
  const doc = documentFor(agreement, locale);
  // ACA-2987: the clickwrap shows the approved English until its translation is signed off.
  const pending = pendingReviewLine(t, [
    "console.setup.requirements.centre.accept.tick",
    "console.setup.requirements.centre.accept.audit",
    `console.setup.requirements.centre.key.${agreement.kind}`,
  ]);
  return (
    <AcceptAgreementPanel
      busy={busy}
      documentHref={doc ? documentHref(doc.path, landingUrl) : null}
      notice={
        pending || agreement.renewal ? (
          <>
            {pending ? (
              <p className="type-caption text-muted" data-testid="accept-pending-review">
                {pending}
              </p>
            ) : null}
            {agreement.renewal ? (
              <Notice
                kind="info"
                title={tn("console.setup.requirements.centre.accept.changedTitle")}
              >
                <span className="inline-flex items-start gap-2">
                  <ArrowsRotateRight aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {tn("console.setup.requirements.centre.accept.changedBody", {
                    previous: agreement.renewal.previousVersion,
                    // In the approved English, an English date (ACA-3020): an Urdu one reorders the line.
                    date: formatDateIn(
                      agreement.renewal.previousAcceptedAt,
                      t.langOf("console.setup.requirements.centre.accept.changedBody"),
                    ),
                    version,
                  })}
                </span>
              </Notice>
            ) : null}
          </>
        ) : null
      }
      submitHint={<ShortcutKbd shortcut={SHORTCUTS.primary} />}
      words={{
        unlocksTitle: tn("console.setup.requirements.centre.accept.unlocksTitle"),
        unlocks: mark(
          `console.setup.requirements.centre.unlocks.${agreement.kind}`,
          t.dynamic(`console.setup.requirements.centre.unlocks.${agreement.kind}`, ""),
        ),
        readFull: tn("console.setup.requirements.centre.accept.readFull", { version }),
        newTab: t("console.setup.requirements.centre.newTab"),
        tick: tn("console.setup.requirements.centre.accept.tick", {
          agreement: name,
          version,
          academy,
        }),
        nameLabel: tn("console.setup.requirements.centre.accept.nameLabel"),
        nameInvalid: tn("console.setup.requirements.centre.accept.nameInvalid"),
        audit: tn("console.setup.requirements.centre.accept.audit", { version }),
        cancel: tn("console.setup.requirements.centre.accept.cancel"),
        submit: tn("console.setup.requirements.centre.accept.submit"),
      }}
      onAccept={onAccept}
      onCancel={onCancel}
    />
  );
}
