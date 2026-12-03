import type { FileRef, PlayerCardExtras } from "@academorix/api";
import { useAthleteAvatarUrl, useCreateCardAvatar } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { RoleAvatar } from "../role-avatar";

const IMAGES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Make (or remake) the athlete's stylised avatar (row 12.25): a `card_photo` upload, then an
 * explicit press and an explicit yes: the photo goes to the avatar provider, so nothing is sent on
 * drop. Shown with a form only when the server says so (`can.makeAvatar`: the athlete's coaches or
 * guardians, with photo consent); without photo consent it says why instead. The server checks
 * consent again and refuses a photoreal result; withdrawing consent deletes the avatar. There is no
 * remove-on-request route yet (owed to the service), so there is no remove button. The server
 * deletes the picked photo once the provider has had it, worked or not (ACA-3979), so after a
 * failed make the picked photo is cleared too: another try starts from a fresh upload instead of
 * sending a photo that is gone.
 */
export function CardAvatarControl({
  x,
  name,
  character,
}: {
  x: PlayerCardExtras;
  name: string;
  /** The character the athlete built (`athlete.avatar`), shown while no stylised avatar exists. */
  character?: unknown;
}) {
  const t = useT();
  const tn = useTn();
  const create = useCreateCardAvatar();
  const current = useAthleteAvatarUrl(x.athleteId);
  const [photo, setPhoto] = useState<FileRef | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ready = photo?.status === "clean";
  const waiting = photo !== null && !ready;

  const make = () => {
    if (!photo || !ready) return;
    create.mutate(
      { athleteId: x.athleteId, photoFileId: photo.id },
      {
        onSuccess: () => {
          setPhoto(null);
          notify.success(t("console.playerCard.avatar.made", { name }));
        },
        onError: (e) => {
          setPhoto(null);
          notify.apiError(e);
        },
      },
    );
  };

  if (!x.photoConsent)
    return (
      <section aria-label={t("console.playerCard.avatar.title")} className="flex flex-col gap-1">
        <h3 className="type-small font-semibold">{t("console.playerCard.avatar.title")}</h3>
        <p className="type-caption text-muted">{t("console.playerCard.avatar.consentNeeded")}</p>
      </section>
    );
  if (!x.can.makeAvatar) return null;

  return (
    <section aria-label={t("console.playerCard.avatar.title")} className="flex flex-col gap-3">
      <div>
        <h3 className="type-small font-semibold">{t("console.playerCard.avatar.title")}</h3>
        <p className="type-caption text-muted">{t("console.playerCard.avatar.help")}</p>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <figure className="m-0 flex w-28 shrink-0 flex-col items-center gap-1 text-center">
          <div className="grid h-36 w-28 place-items-center overflow-hidden rounded-surface border border-separator bg-surface-secondary">
            {current ? (
              <img
                alt={t("console.playerCard.avatar.currentAlt", { name })}
                className="size-full object-contain"
                src={current}
              />
            ) : (
              <RoleAvatar
                decorative
                avatar={character}
                className="size-24"
                name={name}
                role="athlete"
                seed={x.athleteId}
              />
            )}
          </div>
          <figcaption className="type-caption text-muted">
            {current
              ? t("console.playerCard.avatar.current")
              : character
                ? t("console.playerCard.avatar.builtCharacter")
                : t("console.playerCard.avatar.none")}
          </figcaption>
        </figure>
        <div className="flex min-w-64 flex-1 flex-col gap-3">
          <FileDropzone
            accept={IMAGES}
            isDisabled={create.isPending}
            label={t("console.playerCard.avatar.photoLabel", { name })}
            purpose="card_photo"
            value={photo}
            onChange={setPhoto}
          />
          {waiting ? (
            <p className="type-caption text-muted" role="status">
              {t("console.playerCard.avatar.scanning")}
            </p>
          ) : null}
          <div>
            <Button
              aria-label={
                x.avatarFileId
                  ? t("console.playerCard.avatar.remakeA11y", { name })
                  : t("console.playerCard.avatar.makeA11y", { name })
              }
              className="min-h-11 sm:min-h-8"
              isDisabled={!ready || create.isPending}
              isPending={create.isPending}
              size="sm"
              variant="secondary"
              onPress={() => setConfirming(true)}
            >
              {create.isPending
                ? t("console.playerCard.avatar.making")
                : x.avatarFileId
                  ? t("console.playerCard.avatar.remake")
                  : t("console.playerCard.avatar.make")}
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: tn("console.playerCard.avatar.confirmTitle", { name }),
          body: tn("console.playerCard.avatar.confirmBody"),
          confirmLabel: tn("console.playerCard.avatar.confirmYes"),
          tone: "default",
        }}
        onConfirm={make}
        onOpenChange={setConfirming}
      />
    </section>
  );
}
