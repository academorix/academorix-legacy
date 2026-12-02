import {
  MEDIA_USE_TARGETS,
  toFileRef,
  type FileRef,
  type MediaLibraryPurpose,
  type UploadPurpose,
} from "@academorix/api";
import { useCopyLibraryMedia, useMediaLibrary, useShowcaseMedia } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Picture } from "@gravity-ui/icons";
import { Button, Modal, Spinner } from "@heroui/react";
import { useCallback, useState } from "react";

import { notify } from "@/components/platform/notify";
import { Pressable } from "@/components/platform/pressable";
import { useI18n } from "@/components/i18n/i18n";

/*
 * <MediaPicker> — the one way an upload slot takes a photo from the academy's media library
 * (ACA-893). Every <FileDropzone> renders it; it shows only where the slot's purpose may take
 * library media (`MEDIA_USE_TARGETS`: a community post, an Activity comment) and only for members
 * who manage the library (`media.manage`, owners and admins). The server re-checks both and the
 * owner service's consent on every call. Picking a photo copies its EXIF-free WebP into a new
 * file of the slot's purpose (`useCopyLibraryMedia`), handed back as a FileRef the form keeps
 * like an upload; a take-down of the source later reaches the copy too.
 */

const KIND_KEY = {
  community_media: "console.media.kind.community_media",
  goal_photo: "console.media.kind.goal_photo",
  staff_official_photo: "console.media.kind.staff_official_photo",
} as const satisfies Record<MediaLibraryPurpose, string>;

/** "Community, added 12 Nov 2026": the words an item is announced and labelled with. */
export function useMediaItemLabel() {
  const { t, format } = useI18n();
  return useCallback(
    (item: { purpose: string; uploadedAt: string }) =>
      t("console.media.item.label", {
        kind: t(
          item.purpose === "goal_photo"
            ? KIND_KEY.goal_photo
            : item.purpose === "staff_official_photo"
              ? KIND_KEY.staff_official_photo
              : KIND_KEY.community_media,
        ),
        date: format.date(item.uploadedAt, { day: "numeric", month: "short", year: "numeric" }),
      }),
    [format, t],
  );
}

/** The kind's word alone ("Community", "Goal check-in", "Staff photo"). */
export function useMediaKindLabel() {
  const { t } = useI18n();
  return useCallback((purpose: MediaLibraryPurpose) => t(KIND_KEY[purpose]), [t]);
}

/** Whether this slot offers the library to this member (the server decides again). */
export function useMediaPickerShown(purpose: UploadPurpose): boolean {
  const canManage = useCan("media.manage", null);
  return canManage && MEDIA_USE_TARGETS.includes(purpose);
}

export function MediaPicker({
  purpose,
  isDisabled,
  onPick,
  className,
}: {
  /** The slot's purpose: the copy is made for it. */
  purpose: UploadPurpose;
  isDisabled?: boolean;
  /** The copied file, clean, ready for the form to keep. */
  onPick: (file: FileRef) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const shown = useMediaPickerShown(purpose);
  const [open, setOpen] = useState(false);
  if (!shown) return null;
  return (
    <>
      <Button
        className={className}
        isDisabled={isDisabled}
        size="sm"
        variant="secondary"
        onPress={() => setOpen(true)}
      >
        <Picture aria-hidden className="size-4" />
        {t("files.library.open")}
      </Button>
      {open ? (
        <MediaPickerDialog
          purpose={purpose}
          onClose={() => setOpen(false)}
          onPick={(file) => {
            setOpen(false);
            onPick(file);
          }}
        />
      ) : null}
    </>
  );
}

function MediaPickerDialog({
  purpose,
  onClose,
  onPick,
}: {
  purpose: UploadPurpose;
  onClose: () => void;
  onPick: (file: FileRef) => void;
}) {
  const lib = useMediaLibrary(undefined, true);
  const copy = useCopyLibraryMedia();
  const [busyId, setBusyId] = useState<string | null>(null);
  const choose = (item: { id: string }) => {
    setBusyId(item.id);
    copy.mutate(
      { fileId: item.id, purpose },
      {
        onSuccess: (file) => onPick(toFileRef(file)),
        onError: (e) => notify.apiError(e),
        onSettled: () => setBusyId(null),
      },
    );
  };
  return (
    <LibraryDialog
      busyId={busyId}
      items={lib.data?.pages.flatMap((p) => p.items) ?? []}
      lib={lib}
      onChoose={choose}
      onClose={onClose}
    />
  );
}

/** One library item as the picker shows it (the media library's or Showcase's read of it). */
interface PickerItem {
  id: string;
  purpose: string;
  uploadedAt: string;
  thumbnailUrl: string;
}

/** The picker's dialog, the same for every source: a grid of the library's derived thumbnails. */
function LibraryDialog({
  lib,
  items,
  busyId,
  onChoose,
  onClose,
}: {
  lib: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => unknown;
  };
  items: readonly PickerItem[];
  busyId: string | null;
  onChoose: (item: PickerItem) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const label = useMediaItemLabel();
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={t("files.library.title")}>
          <Modal.CloseTrigger aria-label={t("files.library.cancel")} />
          <Modal.Header>
            <Modal.Heading>{t("files.library.title")}</Modal.Heading>
            <p className="type-small text-muted">{t("files.library.description")}</p>
          </Modal.Header>
          <Modal.Body aria-busy={lib.isPending || busyId !== null || undefined}>
            {lib.isPending ? (
              <p className="type-small flex items-center gap-2 text-muted" role="status">
                <Spinner aria-hidden size="sm" />
                {t("files.library.title")}
              </p>
            ) : lib.isError ? (
              <p className="type-small text-danger" role="alert">
                {lib.error instanceof Error ? lib.error.message : t("files.error.generic")}
              </p>
            ) : items.length === 0 ? (
              <p className="type-small text-muted" role="status">
                {t("files.library.empty")}
              </p>
            ) : (
              <ul
                aria-label={t("files.library.title")}
                className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3"
              >
                {items.map((item) => {
                  const words = label(item);
                  const busy = busyId === item.id;
                  return (
                    <li key={item.id}>
                      <Pressable
                        aria-label={t("files.library.useNamed", { item: words })}
                        className="group relative block w-full overflow-hidden rounded-surface border border-separator bg-surface-secondary text-start data-[hovered=true]:bg-surface-tertiary"
                        isDisabled={busyId !== null}
                        onPress={() => onChoose(item)}
                      >
                        <img
                          alt=""
                          className="aspect-square w-full object-cover"
                          loading="lazy"
                          src={item.thumbnailUrl}
                        />
                        <span className="block truncate px-2 py-1.5 type-caption text-muted">
                          {words}
                        </span>
                        {busy ? (
                          <span
                            className="absolute inset-0 flex items-center justify-center gap-2 bg-surface/80 type-small"
                            role="status"
                          >
                            <Spinner aria-hidden size="sm" />
                            {t("files.library.adding")}
                          </span>
                        ) : null}
                      </Pressable>
                    </li>
                  );
                })}
              </ul>
            )}
          </Modal.Body>
          <Modal.Footer>
            {lib.hasNextPage ? (
              <Button
                isDisabled={lib.isFetchingNextPage}
                size="sm"
                variant="tertiary"
                onPress={() => void lib.fetchNextPage()}
              >
                {lib.isFetchingNextPage ? <Spinner aria-hidden size="sm" /> : null}
                {t("console.media.loadMore")}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onPress={onClose}>
              {t("files.library.cancel")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * The same picker for a Showcase piece (spec 059 requirement 8.2): the library as Showcase may
 * read it (`showcase.edit`, through the same consent checks, never a take-down), and choosing an
 * item hands its id to the piece (the server adds it after checking it again). No upload: a Maker
 * can't bring a new photo of a person into Showcase.
 */
export function ShowcaseMediaPicker({
  isDisabled,
  busy,
  onSelect,
  className,
}: {
  isDisabled?: boolean;
  /** The id being added, while the piece takes it. */
  busy?: string | null;
  onSelect: (fileId: string) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const lib = useShowcaseMedia(undefined, open);
  return (
    <>
      <Button
        className={className}
        isDisabled={isDisabled}
        size="sm"
        variant="secondary"
        onPress={() => setOpen(true)}
      >
        <Picture aria-hidden className="size-4" />
        {t("files.library.open")}
      </Button>
      {open ? (
        <LibraryDialog
          busyId={busy ?? null}
          items={lib.data?.pages.flatMap((p) => p.items) ?? []}
          lib={lib}
          onChoose={(item) => {
            setOpen(false);
            onSelect(item.id);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
