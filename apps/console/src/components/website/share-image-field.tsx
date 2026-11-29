import { UPLOAD_IMAGE_MIME, type FileRef } from "@academorix/api";
import { useAttachSiteShareImage } from "@academorix/api/react";
import { SITE_LIMITS } from "@academorix/domain";
import { TrashBin } from "@gravity-ui/icons";
import { Button, Description, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/components/i18n/i18n";

/*
 * The share image (ACA-712, SEO audit A5): the picture a link preview shows when the site or a
 * page is shared. It is uploaded through the files service (`site_share_image`: virus-scanned,
 * published only as its EXIF / GPS-free copy) and attached to the academy by the server, which
 * answers the public address the draft keeps in `seo.ogImage`. Typing an https address still
 * works, for an image hosted elsewhere. Used by both the Website editor and the classic editor.
 */

/** Pictures only (no SVG, no PDF): what the files service derives a public copy from. */
const SHARE_IMAGE_ACCEPT = UPLOAD_IMAGE_MIME.filter((m) => m !== "image/svg+xml");

export function ShareImageField({
  value,
  onChange,
}: {
  value: string | null | undefined;
  onChange: (url: string | null) => void;
}) {
  const t = useT();
  const attach = useAttachSiteShareImage();
  const [ref, setRef] = useState<FileRef | null>(null);
  const [broken, setBroken] = useState<string | null>(null);

  const onUploaded = (f: FileRef | null) => {
    setRef(f);
    if (f?.status !== "clean") return;
    attach.mutate(
      { fileId: f.id },
      {
        onSuccess: ({ url }) => {
          setRef(null);
          setBroken(null);
          onChange(url);
          notify.success(t("console.website.shareImage.added"));
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <div className="grid gap-3">
      <p className="type-small font-medium!">{t("console.settings.website.ogImage")}</p>
      {value && broken !== value ? (
        <div className="flex items-start gap-3">
          {/* The public copy can take a few seconds after the scan; a failed load hides it. */}
          <img
            alt={t("console.website.shareImage.current")}
            className="aspect-[1.91/1] w-48 rounded-surface border border-separator bg-surface-secondary object-cover"
            src={value}
            onError={() => setBroken(value)}
          />
          <Button
            isIconOnly
            aria-label={t("console.website.shareImage.remove")}
            size="sm"
            variant="ghost"
            onPress={() => onChange(null)}
          >
            <TrashBin />
          </Button>
        </div>
      ) : null}
      <FileDropzone
        accept={SHARE_IMAGE_ACCEPT}
        description={t("console.website.shareImage.uploadHelp")}
        isDisabled={attach.isPending}
        label={t("console.website.shareImage.upload")}
        purpose="site_share_image"
        value={ref}
        onChange={onUploaded}
      />
      {attach.isPending ? (
        <p aria-live="polite" className="type-small text-muted">
          {t("console.website.shareImage.attaching")}
        </p>
      ) : null}
      <TextField
        maxLength={SITE_LIMITS.url}
        value={value ?? ""}
        onChange={(v) => onChange(v.trim() || null)}
      >
        <Label>{t("console.website.shareImage.address")}</Label>
        <Input dir="ltr" inputMode="url" />
        <Description>{t("console.settings.website.ogImageHelp")}</Description>
      </TextField>
    </div>
  );
}
