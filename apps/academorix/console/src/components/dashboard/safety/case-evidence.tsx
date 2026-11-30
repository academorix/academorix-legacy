import type { FileRef } from "@academorix/api";
import { useCaseEvidenceUrl, useUpdateSafeguardingCase } from "@academorix/api/react";
import { Paperclip } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { placeActions, useActionRunner, type ActionDef } from "@/components/platform/actions";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/components/i18n/i18n";

import { DrawerSection } from "../drawer";
import { EVIDENCE_COST } from "./safeguarding-model";

/**
 * Evidence on a safeguarding case (row 15.30): sealed to the case's readers — each file is
 * signed per read by safety, which logs it. Readers add more as `safeguarding_evidence` uploads.
 * Attaching is append-only and cannot be undone, so it asks by cost: type the case reference,
 * then hold. Each file shows its scan state; only a file the scan found clean is opened.
 */
export function CaseEvidence({
  caseId,
  fileIds,
  reference,
}: {
  caseId: string;
  fileIds: readonly string[];
  /** What is typed to confirm: the case reference, never a child's name. */
  reference: string;
}) {
  const t = useT();
  const update = useUpdateSafeguardingCase();
  const runner = useActionRunner();
  const [picked, setPicked] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);

  const attach = () => {
    const def: ActionDef<FileRef[]> = {
      id: "attach-evidence",
      label: t("console.care.safety.safeguarding.attachEvidence"),
      needs: "one",
      cost: EVIDENCE_COST,
      subject: () => reference,
      done: () => t("console.care.safety.safeguarding.evidenceAdded"),
      run: async () => {
        await update.mutateAsync({ caseId, note: "", addEvidence: picked.map((f) => f.id) });
        setPicked([]);
      },
    };
    const placed = placeActions([def], "record", [picked])[0];
    if (placed) void runner.run(placed, [picked], { spot: "record", anchor: "button" });
  };

  return (
    <DrawerSection title={`${t("console.care.safety.safeguarding.evidence")} (${fileIds.length})`}>
      <p className="type-small text-muted">{t("console.care.safety.safeguarding.evidenceHint")}</p>
      {fileIds.length ? (
        <ul className="flex flex-col gap-2">
          {fileIds.map((id, n) => (
            <li key={id}>
              <EvidenceLink caseId={caseId} fileId={id} n={n + 1} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small text-muted">{t("console.care.safety.safeguarding.noEvidence")}</p>
      )}
      <FileDropzone
        multiple
        maxFiles={5}
        purpose="safeguarding_evidence"
        label={t("console.care.safety.safeguarding.addEvidence")}
        value={picked}
        onChange={setPicked}
        onBusyChange={setBusy}
      />
      <div className="space-y-1">
        <Button
          isDisabled={!picked.length || busy}
          isPending={update.isPending}
          variant="secondary"
          onPress={attach}
        >
          {t("console.care.safety.safeguarding.attachEvidence")}
        </Button>
        <p className="type-small text-muted">
          {t("console.care.safety.safeguarding.evidenceCannotUndo")}
        </p>
      </div>
      {runner.host}
    </DrawerSection>
  );
}

function EvidenceLink({ caseId, fileId, n }: { caseId: string; fileId: string; n: number }) {
  const t = useT();
  // The case's own evidence link (safety caseEvidenceUrl) is the one answer: the server signs it
  // only for the case's readers and only for a file the scan found clean ("This file is not
  // ready" otherwise). The generic file-status route answers not found to case readers, so it is
  // not asked (lead verdict N5(b)): no link that never opens, no query asked again for ever.
  const url = useCaseEvidenceUrl(caseId, fileId);
  const held = !url.data;
  const cls =
    "inline-flex items-center gap-1 rounded-control border border-separator px-2 py-1 type-caption";
  const label = (
    <>
      <Paperclip aria-hidden className="size-3.5 shrink-0" />
      {t("console.care.safety.safeguarding.evidenceLink", { n })}
    </>
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {!held ? (
        <a
          aria-label={t("console.care.safety.safeguarding.evidenceA11y", { n })}
          className={`${cls} hover:bg-surface-row-hover`}
          href={url.data.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          {label}
        </a>
      ) : (
        <span className={`${cls} text-muted`}>{label}</span>
      )}
      {url.error ? (
        <span className="type-small text-muted">{(url.error as Error).message}</span>
      ) : null}
    </span>
  );
}
