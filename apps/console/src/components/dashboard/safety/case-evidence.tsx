import type { FileRef } from "@academorix/api";
import { useCaseEvidenceUrl, useUpdateSafeguardingCase } from "@academorix/api/react";
import { Paperclip } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { DrawerSection } from "../drawer";

/**
 * Evidence on a safeguarding case (row 15.30): sealed to the case's readers — each file is
 * signed per read by safety, which logs it. Readers add more as `safeguarding_evidence` uploads.
 */
export function CaseEvidence({ caseId, fileIds }: { caseId: string; fileIds: readonly string[] }) {
  const t = useT();
  const update = useUpdateSafeguardingCase();
  const [picked, setPicked] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    try {
      await update.mutateAsync({ caseId, note: "", addEvidence: picked.map((f) => f.id) });
      setPicked([]);
      notify.success(t("console.care.safety.safeguarding.evidenceAdded"));
    } catch (e) {
      notify.danger(t("console.care.safety.safeguarding.updateFailed"), {
        description: errorSentence(e),
      });
    }
  };

  return (
    <DrawerSection title={`${t("console.care.safety.safeguarding.evidence")} (${fileIds.length})`}>
      <p className="type-small text-muted">{t("console.care.safety.safeguarding.evidenceHint")}</p>
      {fileIds.length ? (
        <div className="flex flex-wrap gap-2">
          {fileIds.map((id, n) => (
            <EvidenceLink key={id} caseId={caseId} fileId={id} n={n + 1} />
          ))}
        </div>
      ) : null}
      <FileDropzone
        multiple
        maxFiles={5}
        purpose="safeguarding_evidence"
        label={t("console.care.safety.safeguarding.addEvidence")}
        value={picked}
        onChange={setPicked}
        onBusyChange={setBusy}
      />
      <div>
        <Button
          isDisabled={!picked.length || busy}
          isPending={update.isPending}
          variant="secondary"
          onPress={() => void add()}
        >
          {t("console.care.safety.safeguarding.attachEvidence")}
        </Button>
      </div>
    </DrawerSection>
  );
}

function EvidenceLink({ caseId, fileId, n }: { caseId: string; fileId: string; n: number }) {
  const t = useT();
  const url = useCaseEvidenceUrl(caseId, fileId);
  const cls =
    "inline-flex items-center gap-1 rounded-control border border-separator px-2 py-1 type-caption";
  const label = (
    <>
      <Paperclip aria-hidden className="size-3.5 shrink-0" />
      {t("console.care.safety.safeguarding.evidenceLink", { n })}
    </>
  );
  return url.data ? (
    <a
      aria-label={t("console.care.safety.safeguarding.evidenceA11y", { n })}
      className={`${cls} hover:bg-surface-secondary`}
      href={url.data.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {label}
    </a>
  ) : (
    <span className={`${cls} text-muted`}>{label}</span>
  );
}
