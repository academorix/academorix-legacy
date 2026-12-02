import {
  isApiError,
  type FileRef,
  type TemplateView,
  type TrialCandidateId,
} from "@academorix/api";
import {
  useDocumentTemplates,
  usePaperFormFileUrl,
  useTrialVideoPaperFormFileUrl,
} from "@academorix/api/react";
import {
  isId,
  PAPER_FORM_ATTESTATION_VERSION,
  type ConsentCenterKind,
  type Id,
  type PaperFormRef,
} from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleXmark, FileText } from "@gravity-ui/icons";
import { Checkbox, Label } from "@heroui/react";
import { useId, useMemo, useState } from "react";

import { Notice } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { errorSentence, notify } from "@/components/platform/notify";
import { useI18n, useT, useTn } from "@/components/i18n/i18n";

import { OverlayForm, ResourceDrawer, StackedDrawer, useOverlayLayer } from "../drawer";
import { SelectField } from "../pickers";
import { ToneChip, useSafetyLabels } from "./kit";
import { consentStandingWord, paperFormProblems, type PaperFormDraft } from "./safeguarding-model";

/*
 * Paper consent forms (ACA-2584, CTO ruling 28 Nov 2026, FIG-88). Staff can never record a consent
 * as if the guardian gave it. For photo, medical sharing, emergency treatment and transport (and the
 * trial video, on the trial record) they may put the guardian's SIGNED PAPER FORM on file: the scan
 * (a private `consent_paper_form` upload), the academy's consent form and the version signed, and
 * the staff attestation, unticked until the person ticks it. It reads "Paper form on file"
 * everywhere, never "Given"; the guardian confirms it (their own decision) or withdraws it in the
 * family app.
 *
 * - `PaperFormDrawer`: the stacked drawer that puts one form on file (the caller saves it).
 * - `ConsentStandingChip`: given by the guardian / paper form on file / no form attached, in words.
 * - `PaperFormMeta`: who put it on file, when, and the form version.
 * - `PaperScanLink` / `TrialPaperScanLink`: the scan as a 5-minute signed link, opened in a new tab.
 */

/** What the drawer hands its caller once every field is filled. */
export interface PaperFormValues {
  kind: ConsentCenterKind | null;
  fileId: Id<"file">;
  formTemplateId: Id<"documentTemplate">;
  formVersion: number;
  attestationVersion: string;
}

export interface PaperFormKindOption {
  kind: ConsentCenterKind;
  /** Why staff can't put a form on file for it (the guardian answered in the app), if so. */
  disabledReason?: string;
}

/** The academy's consent forms (documents templates of kind `consent`), active ones only. */
function useConsentForms() {
  const q = useDocumentTemplates(false);
  const forms = useMemo(
    () => (q.data ?? []).filter((x) => x.kind === "consent" && x.status === "active"),
    [q.data],
  );
  return { q, forms };
}

function versionOptions(form: TemplateView | undefined, t: ReturnType<typeof useT>) {
  if (!form) return [];
  return Array.from({ length: form.version }, (_, i) => form.version - i).map((v) => ({
    id: String(v),
    label:
      v === form.version
        ? t("console.paperForm.versionCurrent", { version: v })
        : t("console.paperForm.versionOption", { version: v }),
  }));
}

export function PaperFormDrawer({
  id,
  subtitle,
  kinds,
  onSave,
}: {
  /** The stacked layer's id (open it with `useStackedOverlay().setIsOpen(id, true)`). */
  id: string;
  /** Whose form it is: the athlete's or trialist's name. */
  subtitle: string;
  /** The kinds to choose from; null when the record has one consent (trial video). */
  kinds: readonly PaperFormKindOption[] | null;
  /**
   * Puts the form on file; rejects with the server's error. Resolves `pending` when the form was
   * received after the guardian's own no and waits for them to confirm it (R2).
   */
  onSave: (values: PaperFormValues) => Promise<PaperFormOutcome>;
}) {
  const t = useT();
  const title = t("console.paperForm.title");
  return (
    <StackedDrawer ariaLabel={title} id={id} size="md">
      <PaperFormBody kinds={kinds} subtitle={subtitle} title={title} onSave={onSave} />
    </StackedDrawer>
  );
}

function PaperFormBody({
  title,
  subtitle,
  kinds,
  onSave,
}: {
  title: string;
  subtitle: string;
  kinds: readonly PaperFormKindOption[] | null;
  onSave: (values: PaperFormValues) => Promise<PaperFormOutcome>;
}) {
  const t = useT();
  const tn = useTn();
  const labels = useSafetyLabels();
  // The layer this form lives in: a dirty form asks before it closes; a saved one closes at once.
  const layer = useOverlayLayer();
  const formId = useId();
  const { q, forms } = useConsentForms();
  const firstOpen = kinds?.find((k) => !k.disabledReason)?.kind ?? null;
  const [draft, setDraft] = useState<Omit<PaperFormDraft, "file">>({
    kind: kinds ? firstOpen : null,
    formTemplateId: null,
    formVersion: null,
    attest: false,
  });
  // The scan as the dropzone hands it back (a FileRef; its id is what the server attaches).
  const [file, setFile] = useState<FileRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const set = <K extends keyof Omit<PaperFormDraft, "file">>(k: K, v: PaperFormDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const form = forms.find((f) => f.id === draft.formTemplateId);
  const problems = paperFormProblems({ ...draft, file }, { needsKind: kinds !== null });
  const message = (p: keyof typeof problems) =>
    shown && problems[p] ? t(`console.paperForm.required.${p}`) : undefined;
  const denied = q.isError && isApiError(q.error, "permission_denied");
  const dirty =
    draft.formTemplateId !== null || file !== null || draft.attest || draft.kind !== firstOpen;

  const save = async () => {
    setShown(true);
    if (Object.values(problems).some(Boolean) || busy) return;
    const { formTemplateId, formVersion } = draft;
    if (
      !file ||
      !formTemplateId ||
      !isId("documentTemplate", formTemplateId) ||
      formVersion === null
    )
      return;
    setSaving(true);
    setFailure(null);
    try {
      const outcome = await onSave({
        kind: kinds?.find((k) => k.kind === draft.kind)?.kind ?? null,
        fileId: file.id,
        formTemplateId,
        formVersion,
        attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
      });
      notify.success(
        t(outcome === "pending" ? "console.paperForm.savedPending" : "console.paperForm.saved"),
      );
      layer.forceClose();
    } catch (e) {
      setFailure(errorSentence(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.paperForm.save"),
        isPending: saving,
        isDisabled: busy,
        form: formId,
      }}
      subtitle={subtitle}
      title={title}
    >
      <OverlayForm className="space-y-5" id={formId} isDirty={dirty} onSubmit={() => void save()}>
        {failure ? (
          <Notice kind="danger" title={t("console.paperForm.failed")}>
            {failure}
          </Notice>
        ) : null}
        <p className="type-small text-muted">{t("console.paperForm.intro")}</p>
        {kinds ? (
          <SelectField
            isRequired
            errorMessage={message("kind")}
            label={t("console.paperForm.kind")}
            options={kinds.map((k) => ({
              id: k.kind,
              label: labels.consentKind(k.kind),
              description: k.disabledReason,
              isDisabled: Boolean(k.disabledReason),
            }))}
            value={draft.kind}
            onChange={(v) => set("kind", kinds.find((k) => k.kind === v)?.kind ?? null)}
          />
        ) : null}
        {denied ? (
          <Notice kind="warning">{t("console.paperForm.formsDenied")}</Notice>
        ) : q.data && forms.length === 0 ? (
          <Notice kind="warning">{t("console.paperForm.formsEmpty")}</Notice>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              isRequired
              description={t("console.paperForm.formHint")}
              errorMessage={message("form") ?? (q.isError ? errorSentence(q.error) : undefined)}
              isLoading={q.isPending}
              label={t("console.paperForm.form")}
              options={forms.map((f) => ({ id: f.id, label: f.title }))}
              value={draft.formTemplateId}
              onChange={(v) => {
                const next = forms.find((f) => f.id === v);
                setDraft((d) => ({
                  ...d,
                  formTemplateId: next?.id ?? null,
                  formVersion: next?.version ?? null,
                }));
              }}
            />
            <SelectField
              isRequired
              errorMessage={message("version")}
              isDisabled={!form}
              label={t("console.paperForm.version")}
              options={versionOptions(form, t)}
              value={draft.formVersion === null ? null : String(draft.formVersion)}
              onChange={(v) => set("formVersion", v === null ? null : Number(v))}
            />
          </div>
        )}
        <div className="space-y-1.5">
          <FileDropzone
            isRequired
            description={t("console.paperForm.scanHint")}
            label={t("console.paperForm.scan")}
            purpose="consent_paper_form"
            value={file}
            onBusyChange={setBusy}
            onChange={setFile}
          />
          {message("scan") ? (
            <p className="type-small text-danger" role="alert">
              {message("scan")}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5 rounded-surface border border-separator p-3">
          <Checkbox isSelected={draft.attest} onChange={(v) => set("attest", v)}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{tn("console.paperForm.attest")}</Label>
            </Checkbox.Content>
          </Checkbox>
          {message("attest") ? (
            <p className="type-small text-danger" role="alert">
              {message("attest")}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** Received after the guardian's no (R2), or put on file. */
export type PaperFormOutcome = "pending" | "on_file";

/** Given by the guardian / paper form on file / no form attached / not given, in words. */
export function ConsentStandingChip({
  state,
}: {
  state: {
    granted: boolean;
    at: string | null;
    askAgain?: boolean;
    basis?: PaperFormBasis;
    paperForm?: { unattributed?: boolean } | null;
    pendingPaper?: { id: string } | boolean | null;
  };
}) {
  const t = useT();
  const word = consentStandingWord(state);
  if (word === "granted")
    return <ToneChip icon={CircleCheck} label={t("console.paperForm.byGuardian")} tone="success" />;
  if (word === "paper")
    return <ToneChip icon={FileText} label={t("console.paperForm.onFile")} tone="accent" />;
  if (word === "paperLegacy")
    return <ToneChip icon={FileText} label={t("console.paperForm.legacy")} tone="warning" />;
  if (word === "unconfirmed")
    return (
      <ToneChip
        icon={CircleExclamation}
        label={t("console.paperForm.unconfirmed")}
        tone="warning"
      />
    );
  if (word === "pending")
    return <ToneChip icon={FileText} label={t("console.paperForm.pending")} tone="warning" />;
  if (word === "askAgain")
    return (
      <ToneChip
        icon={CircleExclamation}
        label={t("console.care.safety.consentReport.askAgain")}
        tone="warning"
      />
    );
  return (
    <ToneChip
      icon={CircleXmark}
      label={
        word === "withdrawn"
          ? t("console.care.safety.consentReport.withdrawn")
          : t("console.care.safety.consentReport.notGiven")
      }
      tone="default"
    />
  );
}

type PaperFormBasis = "person" | "paper" | "paper_legacy";

/** "Put on file by Sara Haddad on 12 November 2026 · form version 3", or the legacy sentence. */
export function PaperFormMeta({ paperForm: p }: { paperForm: PaperFormRef }) {
  const t = useT();
  const { format } = useI18n();
  const date = format.date(p.attestedAt, "long");
  return (
    <span className="type-small block text-muted">
      {p.unattributed
        ? t("console.paperForm.unconfirmed")
        : p.source === "upload" && p.formVersion !== null
          ? t("console.paperForm.meta", {
              name: p.attestedByName,
              date,
              version: p.formVersion,
            })
          : t("console.paperForm.metaLegacy", { date })}
    </span>
  );
}

/** The scan of a paper form on an athlete's consent: a 5-minute link, opened in a new tab. */
export function PaperScanLink({
  athleteId,
  paperForm,
}: {
  athleteId: Id<"athlete">;
  paperForm: PaperFormRef;
}) {
  const q = usePaperFormFileUrl(athleteId, paperForm.hasFile ? paperForm.id : null);
  return <ScanLink url={q.data?.url ?? null} />;
}

/** The scan of a trial video paper form. */
export function TrialPaperScanLink({ candidateId }: { candidateId: TrialCandidateId }) {
  const q = useTrialVideoPaperFormFileUrl(candidateId);
  return <ScanLink url={q.data?.url ?? null} />;
}

function ScanLink({ url }: { url: string | null }) {
  const t = useT();
  if (!url) return null;
  return (
    <ExternalLink className="type-small font-medium" href={url}>
      {t("console.paperForm.openScan")}
    </ExternalLink>
  );
}
