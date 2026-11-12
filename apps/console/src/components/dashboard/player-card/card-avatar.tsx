import type { FileRef, PlayerCardExtras } from "@academorix/api";
import { useCreateCardAvatar } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

const IMAGES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Make (or remake) the athlete's stylised avatar (row 12.25): a `card_photo` upload, then an
 * explicit press — the photo goes to the avatar provider, so nothing is sent on drop. Shown only
 * when the server says so (`can.makeAvatar`: the athlete's coaches or guardians, with photo
 * consent); the server checks consent again and refuses a photoreal result.
 */
export function CardAvatarControl({ x, name }: { x: PlayerCardExtras; name: string }) {
  const t = useT();
  const create = useCreateCardAvatar();
  const [photo, setPhoto] = useState<FileRef | null>(null);
  const ready = photo?.status === "clean";

  const make = () => {
    if (!photo || !ready) return;
    create.mutate(
      { athleteId: x.athleteId, photoFileId: photo.id },
      {
        onSuccess: () => {
          setPhoto(null);
          notify.success(t("console.playerCard.avatar.made", { name }));
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <section aria-label={t("console.playerCard.avatar.title")} className="flex flex-col gap-3">
      <div>
        <h3 className="type-small font-semibold">{t("console.playerCard.avatar.title")}</h3>
        <p className="type-caption text-muted">{t("console.playerCard.avatar.help")}</p>
      </div>
      <FileDropzone
        accept={IMAGES}
        isDisabled={create.isPending}
        label={t("console.playerCard.avatar.photoLabel", { name })}
        purpose="card_photo"
        value={photo}
        onChange={setPhoto}
      />
      <div>
        <Button
          aria-label={
            x.avatarFileId
              ? t("console.playerCard.avatar.remakeA11y", { name })
              : t("console.playerCard.avatar.makeA11y", { name })
          }
          isDisabled={!ready || create.isPending}
          size="sm"
          variant="secondary"
          onPress={make}
        >
          {create.isPending
            ? t("console.playerCard.avatar.making")
            : x.avatarFileId
              ? t("console.playerCard.avatar.remake")
              : t("console.playerCard.avatar.make")}
        </Button>
      </div>
    </section>
  );
}
