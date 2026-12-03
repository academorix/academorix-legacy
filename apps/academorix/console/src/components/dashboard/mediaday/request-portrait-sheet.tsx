import { useAdminAthletes, useRequestPortrait } from "@academorix/api/react";
import type { FileRef } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox } from "../pickers";

/*
 * Request a portrait (ACA-867, board MediaDayPortraits): pick an active athlete, add one reference
 * photo and one to six photos of the real kit, then ask. The photos go through the shared upload
 * field (`portrait_reference` / `portrait_kit`: private bucket, virus scan); the request is sent
 * only once every photo is clean. There is no free text: the method is the product's own. The
 * server decides everything else (permission on the athlete's branch, one live job per athlete,
 * credits) and answers with an `ApiError` message that the toast shows.
 */

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const KIT_MAX = 6;

export function RequestPortraitSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const title = t("console.mediaday.portraits.request");
  return (
    <OverlaySheet
      ariaLabel={title}
      isOpen={isOpen}
      size="md"
      onOpenChange={(open) => !open && onClose()}
    >
      {isOpen ? <Body title={title} /> : null}
    </OverlaySheet>
  );
}

function Body({ title }: { title: string }) {
  const t = useT();
  const layer = useOverlayLayer();
  const athletes = useAdminAthletes();
  const request = useRequestPortrait();
  const [athleteId, setAthleteId] = useState<string | null>(null);
  const [reference, setReference] = useState<FileRef | null>(null);
  const [kit, setKit] = useState<FileRef[]>([]);
  const [uploading, setUploading] = useState(false);

  const options = useMemo(
    () =>
      (athletes.data ?? [])
        .filter((row) => row.athlete.status === "active")
        .map((row) => ({
          id: row.athlete.id,
          label: `${row.athlete.firstName} ${row.athlete.lastName}`.trim(),
        })),
    [athletes.data],
  );

  const photos = reference ? [reference, ...kit] : kit;
  const checking = photos.some((p) => p.status !== "clean");
  const complete = athleteId !== null && reference !== null && kit.length >= 1;
  const ready = complete && !checking && !uploading;

  const run = async () => {
    if (!ready || !athleteId || !reference) return;
    try {
      await request.mutateAsync({
        athleteId: athleteId as Id<"athlete">,
        referenceFileId: reference.id,
        kitFileIds: kit.map((k) => k.id),
      });
      notify.success(t("console.mediaday.portraits.sheet.done"));
      layer.forceClose();
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.mediaday.portraits.sheet.submit"),
        onPress: () => void run(),
        isPending: request.isPending,
        isDisabled: !ready || request.isPending,
      }}
      title={title}
    >
      <OverlayForm
        className="space-y-5"
        id="mediaday-request-portrait"
        isDirty={athleteId !== null || photos.length > 0}
        onSubmit={(e) => e.preventDefault()}
      >
        <EntityCombobox
          isRequired
          isLoading={athletes.isPending}
          label={t("console.mediaday.portraits.col.athlete")}
          options={options}
          value={athleteId}
          onChange={setAthleteId}
        />
        <FileDropzone
          accept={IMAGE_TYPES}
          description={t("console.mediaday.portraits.sheet.referenceHint")}
          isRequired
          label={t("console.mediaday.portraits.sheet.reference")}
          purpose="portrait_reference"
          value={reference}
          onBusyChange={setUploading}
          onChange={setReference}
        />
        <FileDropzone
          accept={IMAGE_TYPES}
          description={t("console.mediaday.portraits.sheet.kitHint")}
          isRequired
          label={t("console.mediaday.portraits.col.kit")}
          maxFiles={KIT_MAX}
          multiple
          purpose="portrait_kit"
          value={kit}
          onBusyChange={setUploading}
          onChange={setKit}
        />
        {complete && checking ? (
          <p aria-live="polite" className="type-small text-muted">
            {t("console.mediaday.portraits.sheet.checking")}
          </p>
        ) : null}
        <p className="type-small text-muted">{t("console.mediaday.portraits.sheet.note")}</p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
