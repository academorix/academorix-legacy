import type { FileRef, StudioProp } from "@academorix/api";
import {
  useArchiveStudioProp,
  useCreateStudioProp,
  useFileDownloadUrl,
  useStudioProps,
} from "@academorix/api/react";
import {
  STUDIO_PROP_IMAGE_MIME,
  STUDIO_PROP_KINDS,
  STUDIO_PROP_NAME_MAX,
  type StudioPropKind,
} from "@academorix/domain";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform/empty-state";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { SelectInput, TextInput } from "./studio-kit";

/*
 * Studio props (row 12.25): the academy's kits, balls, cones and trophies, made by an image→3D
 * provider from a reference picture of the object (never a person — the copy says so), then
 * placed on the board as equipment that shows the picture. Making one sends the picture to the
 * provider, so nothing is sent on drop: the coach presses "Make prop". The server checks the
 * kind, the name, that the picture is the caller's own clean prop image, and who may archive.
 */

/** A prop's reference image (256 px), or nothing while it's unsigned. */
function PropThumb({ prop }: { prop: StudioProp }) {
  const t = useT();
  const signed = useFileDownloadUrl(prop.imageFileId, "256");
  return signed.data?.url ? (
    <img
      alt={t("console.studio.props.imageAlt", { name: prop.name })}
      className="size-10 shrink-0 rounded-control bg-surface-secondary object-contain"
      draggable={false}
      src={signed.data.url}
    />
  ) : (
    <span aria-hidden className="size-10 shrink-0 rounded-control bg-surface-secondary" />
  );
}

/** Make a prop: kind, name, a reference image, then an explicit press. */
function NewProp() {
  const t = useT();
  const create = useCreateStudioProp();
  const [kind, setKind] = useState<StudioPropKind>("ball");
  const [name, setName] = useState("");
  const [image, setImage] = useState<FileRef | null>(null);
  const ready = image?.status === "clean" && name.trim().length > 0;

  const make = () => {
    if (!image || !ready) return;
    create.mutate(
      { kind, name: name.trim(), imageFileId: image.id },
      {
        onSuccess: (p) => {
          setImage(null);
          setName("");
          notify.success(t("console.studio.props.made", { name: p.name }));
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <section aria-label={t("console.studio.props.newTitle")} className="space-y-2">
      <h3 className="type-label">{t("console.studio.props.newTitle")}</h3>
      <p className="type-small text-muted">{t("console.studio.props.help")}</p>
      <SelectInput<StudioPropKind>
        disabled={create.isPending}
        label={t("console.studio.props.kind")}
        options={STUDIO_PROP_KINDS.map((k) => ({
          id: k,
          label: t.dynamic(`console.studio.props.kind.${k}`, k),
        }))}
        value={kind}
        onChange={setKind}
      />
      <TextInput
        disabled={create.isPending}
        label={t("console.studio.props.name")}
        maxLength={STUDIO_PROP_NAME_MAX}
        placeholder={t("console.studio.props.namePlaceholder")}
        value={name}
        onChange={setName}
      />
      <FileDropzone
        accept={STUDIO_PROP_IMAGE_MIME}
        description={t("console.studio.props.imageHelp")}
        isDisabled={create.isPending}
        label={t("console.studio.props.image")}
        purpose="studio_prop_image"
        value={image}
        onChange={setImage}
      />
      <Button
        isDisabled={!ready || create.isPending}
        isPending={create.isPending}
        size="sm"
        variant="secondary"
        onPress={make}
      >
        {create.isPending ? t("console.studio.props.making") : t("console.studio.props.make")}
      </Button>
    </section>
  );
}

/**
 * The props tab of the board editor: the academy's props with "Add to board", and the form to
 * make a new one. Read-only boards list the props without the actions.
 */
export function PropsPanel({
  readOnly,
  onPlace,
}: {
  readOnly: boolean;
  onPlace: (prop: StudioProp) => void;
}) {
  const t = useT();
  const q = useStudioProps();
  const archive = useArchiveStudioProp();
  const [archiving, setArchiving] = useState<StudioProp | null>(null);
  const props = q.data ?? [];

  return (
    <div className="space-y-4">
      {q.isPending ? (
        <RowsSkeleton label={t("console.studio.props.loading")} rows={3} />
      ) : q.error ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : props.length === 0 ? (
        <EmptyState
          className="py-4"
          title={t("console.studio.props.empty")}
          why={t("console.studio.props.emptyWhy")}
        />
      ) : (
        <ul aria-label={t("console.studio.props.list")} className="space-y-1.5">
          {props.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <PropThumb prop={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate type-small font-semibold">{p.name}</span>
                <span className="type-small text-muted">
                  {t.dynamic(`console.studio.props.kind.${p.kind}`, p.kind)}
                </span>
              </span>
              {!readOnly ? (
                <Button
                  isIconOnly
                  aria-label={t("console.studio.props.placeA11y", { name: p.name })}
                  size="sm"
                  variant="secondary"
                  onPress={() => onPlace(p)}
                >
                  <Plus aria-hidden className="size-4" />
                </Button>
              ) : null}
              {!readOnly && p.canEdit ? (
                <Button
                  isIconOnly
                  aria-label={t("console.studio.props.archiveA11y", { name: p.name })}
                  size="sm"
                  variant="ghost"
                  onPress={() => setArchiving(p)}
                >
                  <TrashBin aria-hidden className="size-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!readOnly ? <NewProp /> : null}
      <ConfirmDialog
        isOpen={archiving !== null}
        spec={
          archiving
            ? {
                title: t("console.studio.props.archiveTitle", { name: archiving.name }),
                body: t("console.studio.props.archiveBody"),
                confirmLabel: t("console.studio.props.archive"),
              }
            : null
        }
        onConfirm={() =>
          archiving
            ? archive
                .mutateAsync({ id: archiving.id })
                .then(() =>
                  notify.success(t("console.studio.props.archived", { name: archiving.name })),
                )
                .catch((e: unknown) => notify.apiError(e))
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
      />
    </div>
  );
}
