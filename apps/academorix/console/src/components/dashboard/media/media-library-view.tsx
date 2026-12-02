import {
  isApiError,
  MEDIA_LIBRARY_PURPOSES,
  type MediaItemView,
  type MediaLibraryPurpose,
} from "@academorix/api";
import { useMediaLibrary, useTakeDownMedia } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button, Chip, Link, Spinner } from "@heroui/react";
import { useState } from "react";

import { EmptyState } from "@/components/platform";
import { useMediaItemLabel, useMediaKindLabel } from "@/components/platform/files/media-picker";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

import { useUrlView, ViewSegment } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { ErrorNote, PageHeader, RowsSkeleton } from "../ui";

/*
 * /communication/media (ACA-893) — the academy's media library: photos it already holds with
 * consent (community posts, goal check-ins, approved staff photos), newest first, filtered by kind
 * (kept in the URL, `?kind=`). Owners and admins (`media.manage`) take a photo down with a reason:
 * it disappears from every screen at once, the reason goes to the audit log, and it is deleted for
 * good after the retention period. A family's consent withdrawal takes photos down the same way,
 * so they leave this page by themselves. Every read and write is re-checked by the server; a
 * refusal is toasted with its message.
 */

const FILTERS = ["all", ...MEDIA_LIBRARY_PURPOSES] as const;
type Filter = (typeof FILTERS)[number];

export function MediaLibraryView() {
  const { t } = useI18n();
  const canManage = useCan("media.manage", null);
  const kind = useMediaKindLabel();
  const label = useMediaItemLabel();
  const [filter, setFilter] = useUrlView<Filter>("kind", FILTERS, "all");
  const purpose: MediaLibraryPurpose | undefined = filter === "all" ? undefined : filter;
  const lib = useMediaLibrary(purpose, canManage);
  const takeDown = useTakeDownMedia();
  const [target, setTarget] = useState<MediaItemView | null>(null);
  const items = lib.data?.pages.flatMap((p) => p.items) ?? [];

  const confirm = async (reason: string) => {
    if (!target) return;
    try {
      await takeDown.mutateAsync({ fileId: target.id, reason });
      notify.success(t("console.media.takedown.done"));
    } catch (e) {
      // A missing reason stays in the dialog; anything else closes it with a toast.
      if (isApiError(e, "invalid_argument")) throw e;
      notify.apiError(e);
    }
  };

  const options = FILTERS.map((f) => {
    const word = f === "all" ? t("console.media.filter.all") : kind(f);
    return { id: f, textValue: word, label: word };
  });

  return (
    <div className="space-y-6" data-testid="media-library">
      <PageHeader
        description={t("console.media.intro")}
        help="media-library"
        title={t("nav.item.media-library")}
        actions={
          <ViewSegment
            ariaLabel={t("console.media.filter.label")}
            options={options}
            value={filter}
            onChange={setFilter}
          />
        }
      />
      {!canManage ? (
        <EmptyState
          className="py-10"
          pictogram="message"
          title={t("error.code.files_media_manage_required")}
        />
      ) : lib.isPending ? (
        <RowsSkeleton label={t("nav.item.media-library")} rows={4} />
      ) : lib.isError ? (
        <ErrorNote error={lib.error} onRetry={() => void lib.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          className="py-10"
          pictogram="message"
          title={t("console.media.empty.title")}
          why={t("console.media.empty.why")}
        />
      ) : (
        <ul
          aria-label={t("nav.item.media-library")}
          className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-4"
        >
          {items.map((item) => {
            const words = label(item);
            return (
              <li
                key={item.id}
                className="flex flex-col overflow-hidden rounded-surface border border-separator bg-surface"
              >
                <Link
                  aria-label={`${words} ${t("console.parts.external.newTab")}`}
                  className="block no-underline outline-none data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus"
                  href={item.previewUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <img
                    alt={words}
                    className="aspect-square w-full bg-surface-secondary object-cover"
                    loading="lazy"
                    src={item.thumbnailUrl}
                  />
                </Link>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <Chip className="self-start" size="sm" variant="soft">
                    <Chip.Label>{kind(item.purpose)}</Chip.Label>
                  </Chip>
                  <p className="type-caption text-muted">{words}</p>
                  <Button
                    aria-label={t("console.media.takedown.actionNamed", { item: words })}
                    className="mt-auto self-start"
                    isDisabled={takeDown.isPending}
                    size="sm"
                    variant="danger-soft"
                    onPress={() => setTarget(item)}
                  >
                    {t("console.media.takedown.action")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canManage && lib.hasNextPage ? (
        <Button
          isDisabled={lib.isFetchingNextPage}
          size="sm"
          variant="secondary"
          onPress={() => void lib.fetchNextPage()}
        >
          {lib.isFetchingNextPage ? <Spinner aria-hidden size="sm" /> : null}
          {t("console.media.loadMore")}
        </Button>
      ) : null}
      <ReasonDialog
        body={
          target ? (
            <div className="space-y-3">
              <img
                alt={label(target)}
                className="size-24 rounded-surface border border-separator object-cover"
                src={target.thumbnailUrl}
              />
              <p className="type-small">{t("console.media.takedown.body")}</p>
            </div>
          ) : null
        }
        confirmLabel={t("console.media.takedown.action")}
        isOpen={target !== null}
        reasonHint={t("console.media.takedown.reasonHint")}
        reasonLabel={t("console.media.takedown.reasonLabel")}
        title={t("console.media.takedown.title")}
        onConfirm={confirm}
        onOpenChange={(open) => !open && setTarget(null)}
      />
    </div>
  );
}
