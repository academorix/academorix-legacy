import {
  OFFICIAL_PHOTO_REASON_MAX,
  OFFICIAL_PHOTO_REASON_MIN,
  type OfficialPhotoReview,
  type OfficialPhotoStatus,
} from "@academorix/oversight-api";
import {
  useDecideOfficialPhoto,
  useIntentKey,
  useMyOfficialPhoto,
  useOfficialPhotoReviews,
  useSubmitOfficialPhoto,
  useVisitInspectorPhoto,
} from "@academorix/oversight-api/react";
import { Avatar, Button, Description, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { FileUpload } from "@/components/file-upload/file-upload";
import { QueryState } from "@/components/kit/kit";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Block, StateChip, type StateTone } from "@/components/settings/parts";
import { useFilePreview, useSignedImage } from "@/components/signed-link/signed-link";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The official photo of an authority member (ACA-1479): the photo an academy checks at the door.
 *
 * - `MyOfficialPhotoBlock` (Your devices, every official): the member's own photo, its standing and the
 *   upload that sends a new one for approval. The approved one stays in use until a new one is approved.
 * - `OfficialPhotoReviewsBlock` (Officials and roles, administrators): the photos waiting, each shown through a
 *   preview link (never kept), approved or refused with a reason. Nobody decides their own photo: the server
 *   says so (`own_photo`).
 * - `InspectorAtTheDoor` (the academy's visit): the assigned inspector's approved photo with the name and the
 *   authority. The server answers only for the visited academy, from the notice until the visit closes, with a
 *   link signed for that read; the page draws it from memory and keeps nothing (no address, no storage).
 */

const TONE: Record<OfficialPhotoStatus["state"], StateTone> = {
  none: "off",
  pending: "waiting",
  approved: "done",
  refused: "problem",
};

export function MyOfficialPhotoBlock() {
  const { t } = useI18n();
  const { date } = useFmt();
  const mine = useMyOfficialPhoto();
  const submit = useSubmitOfficialPhoto();
  // One intent per photo sent: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  // A new upload control after each send, so the next photo starts clean.
  const [round, setRound] = useState(0);
  return (
    <Block
      aside={
        mine.data ? (
          <StateChip
            label={t(`oversight.officialPhoto.state.${mine.data.state}`)}
            tone={TONE[mine.data.state]}
          />
        ) : null
      }
      title={t("oversight.officialPhoto.mine.title")}
    >
      <p className="text-sm text-muted">{t("oversight.officialPhoto.mine.intro")}</p>
      <QueryState query={mine} rows={2}>
        {(status) => (
          <div className="space-y-3">
            <p aria-live="polite" className="text-sm" role="status">
              {status.state === "pending"
                ? t("oversight.officialPhoto.mine.pending", {
                    date: status.submittedAt ? date(status.submittedAt) : "",
                  })
                : status.state === "approved"
                  ? t("oversight.officialPhoto.mine.approved", {
                      date: status.decidedAt ? date(status.decidedAt) : "",
                    })
                  : status.state === "refused"
                    ? t("oversight.officialPhoto.mine.refused", {
                        reason: status.refusedReason ?? "",
                      })
                    : t("oversight.officialPhoto.mine.none")}
            </p>
            {status.state === "pending" && status.approvedInUse ? (
              <p className="text-xs text-muted">{t("oversight.officialPhoto.mine.stillInUse")}</p>
            ) : null}
            <FileUpload
              key={round}
              camera
              hint={t("oversight.officialPhoto.mine.hint")}
              isDisabled={submit.isPending}
              label={t("oversight.officialPhoto.mine.upload")}
              purpose="official_photo"
              onChange={(file) => {
                if (!file) return;
                submit.mutate(
                  { fileId: file.fileId },
                  {
                    intentKey: intent,
                    onSuccess: () => {
                      notify.success(t("oversight.officialPhoto.mine.sent"));
                      setRound((r) => r + 1);
                    },
                    onError: () => notify.error(t("oversight.state.error.title")),
                  },
                );
              }}
            />
          </div>
        )}
      </QueryState>
    </Block>
  );
}

function ReviewPhoto({ review }: { review: OfficialPhotoReview }) {
  const { t, text } = useI18n();
  const preview = useFilePreview(review.fileId);
  const name = text(review.official.name);
  return (
    <Avatar className="size-20 shrink-0 rounded-surface">
      {preview.url ? (
        <Avatar.Image
          alt={t("oversight.officialPhoto.review.photoOf", { name })}
          className="object-cover"
          src={preview.url}
        />
      ) : null}
      <Avatar.Fallback
        aria-label={
          preview.failed ? t("oversight.officialPhoto.review.notShown", { name }) : undefined
        }
        className="text-xs text-muted"
        role={preview.failed ? "img" : undefined}
      >
        {preview.failed ? t("oversight.officialPhoto.review.notShownShort") : null}
      </Avatar.Fallback>
    </Avatar>
  );
}

function RefuseSheet({ review, onClose }: { review: OfficialPhotoReview; onClose: () => void }) {
  const { t, text } = useI18n();
  const decide = useDecideOfficialPhoto();
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const trimmed = reason.trim();
  const fits =
    trimmed.length >= OFFICIAL_PHOTO_REASON_MIN && trimmed.length <= OFFICIAL_PHOTO_REASON_MAX;
  return (
    <OverlaySheet
      dirty={reason !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isPending={decide.isPending}
            size="sm"
            variant="danger"
            onPress={() => {
              if (!fits) {
                setInvalid(true);
                return;
              }
              decide.mutate(
                { officialId: review.official.id, decision: "refuse", reason: trimmed },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    notify.success(
                      t("oversight.officialPhoto.review.refused", {
                        name: text(review.official.name),
                      }),
                    );
                    onClose();
                  },
                  onError: () => notify.error(t("oversight.state.error.title")),
                },
              );
            }}
          >
            {t("oversight.officialPhoto.review.refuse")}
          </Button>
        </>
      }
      kicker={text(review.official.name)}
      title={t("oversight.officialPhoto.review.refuseTitle")}
      onClose={onClose}
    >
      <TextField
        isRequired
        className="w-full"
        isInvalid={invalid}
        value={reason}
        onChange={(v) => {
          setReason(v);
          setInvalid(false);
        }}
      >
        <Label>{t("oversight.officialPhoto.review.reason")}</Label>
        <TextArea className="text-base sm:text-sm" maxLength={OFFICIAL_PHOTO_REASON_MAX} rows={3} />
        <Description>
          {t("oversight.officialPhoto.review.reasonHint", {
            min: OFFICIAL_PHOTO_REASON_MIN,
            max: OFFICIAL_PHOTO_REASON_MAX,
          })}
        </Description>
        <FieldError>
          {t("oversight.officialPhoto.review.reasonError", {
            min: OFFICIAL_PHOTO_REASON_MIN,
            max: OFFICIAL_PHOTO_REASON_MAX,
          })}
        </FieldError>
      </TextField>
    </OverlaySheet>
  );
}

function ReviewRow({ review, ownId }: { review: OfficialPhotoReview; ownId: string }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const decide = useDecideOfficialPhoto();
  const intent = useIntentKey();
  const [refusing, setRefusing] = useState(false);
  const name = text(review.official.name);
  const own = review.official.id === ownId;
  return (
    <li className="flex flex-wrap items-center gap-4 py-3">
      <ReviewPhoto review={review} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">
          {t("oversight.officialPhoto.review.sent", { date: date(review.submittedAt) })}
        </span>
        {own ? (
          <span className="block text-xs text-muted">
            {t("oversight.officialPhoto.review.ownPhoto")}
          </span>
        ) : null}
      </span>
      {own ? null : (
        <span className="flex flex-wrap gap-2">
          <Button
            aria-label={t("oversight.officialPhoto.review.approveNamed", { name })}
            isPending={decide.isPending}
            size="sm"
            variant="primary"
            onPress={() =>
              decide.mutate(
                { officialId: review.official.id, decision: "approve" },
                {
                  intentKey: intent,
                  onSuccess: () =>
                    notify.success(t("oversight.officialPhoto.review.approved", { name })),
                  onError: () => notify.error(t("oversight.state.error.title")),
                },
              )
            }
          >
            {t("oversight.officialPhoto.review.approve")}
          </Button>
          <Button
            aria-label={t("oversight.officialPhoto.review.refuseNamed", { name })}
            size="sm"
            variant="secondary"
            onPress={() => setRefusing(true)}
          >
            {t("oversight.officialPhoto.review.refuse")}
          </Button>
        </span>
      )}
      {refusing ? <RefuseSheet review={review} onClose={() => setRefusing(false)} /> : null}
    </li>
  );
}

/** The photos waiting for an administrator's decision; nothing at all for anyone else. */
export function OfficialPhotoReviewsBlock({
  administrator,
  ownId,
}: {
  administrator: boolean;
  ownId: string;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const reviews = useOfficialPhotoReviews(administrator);
  if (!administrator) return null;
  const count = reviews.data?.items.length ?? 0;
  return (
    <Block
      aside={count > 0 ? <span className="text-sm text-muted">{n(count)}</span> : null}
      title={t("oversight.officialPhoto.review.title")}
    >
      <p className="text-sm text-muted">{t("oversight.officialPhoto.review.intro")}</p>
      <QueryState query={reviews} rows={2}>
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-sm text-muted">{t("oversight.officialPhoto.review.empty")}</p>
          ) : (
            <ul className="divide-y divide-separator">
              {data.items.map((r) => (
                <ReviewRow key={r.official.id} ownId={ownId} review={r} />
              ))}
            </ul>
          )
        }
      </QueryState>
    </Block>
  );
}

/** The assigned inspector at the academy's door: photo, name and authority. Nothing outside the visit's window. */
export function InspectorAtTheDoor({ visitId }: { visitId: string }) {
  const { t, text } = useI18n();
  const read = useVisitInspectorPhoto(visitId);
  const shown = useSignedImage(read.data?.photo?.url ?? null);
  // Outside the window the server answers `not_found`: the visit card simply has no photo.
  if (!read.data) return null;
  const { inspector, authority } = read.data;
  const name = text(inspector.name);
  return (
    <figure className="flex items-center gap-4" data-testid="inspector-photo">
      <Avatar className="size-24 shrink-0 rounded-surface">
        {shown.src ? (
          <Avatar.Image
            alt={t("oversight.officialPhoto.door.photoOf", { name })}
            className="object-cover"
            src={shown.src}
          />
        ) : null}
        <Avatar.Fallback
          aria-label={shown.src ? undefined : t("oversight.officialPhoto.door.noPhotoOf", { name })}
          className="text-lg font-medium"
          role={shown.src ? undefined : "img"}
        >
          <span dir="ltr">{inspector.initials}</span>
        </Avatar.Fallback>
      </Avatar>
      <figcaption className="min-w-0 space-y-0.5">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{text(authority.name)}</span>
        <span className="block text-xs text-muted">
          {read.data.photo
            ? shown.failed
              ? t("oversight.officialPhoto.door.notShown")
              : t("oversight.officialPhoto.door.approved", { authority: authority.shortName })
            : t("oversight.officialPhoto.door.none", { authority: authority.shortName })}
        </span>
      </figcaption>
    </figure>
  );
}
