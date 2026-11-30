import type {
  BrandLogoFile,
  BrandLogoSlot,
  BrandValues,
  FileRef,
  UploadPurpose,
} from "@academorix/oversight-api";
import { clsx } from "clsx";
import { useState } from "react";

import { FileUpload } from "@/components/file-upload/file-upload";
import { OrgTile } from "@/components/kit/kit";
import { Block, Ltr } from "@/components/settings/parts";
import { useFilePreview } from "@/components/signed-link/signed-link";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import type { Mode } from "@/functions/theme.function";

/*
 * Settings, brand: the logo files (design canvas, boards CcBrandSetupP1 and P2). Each version (on light
 * backgrounds, on dark backgrounds, the tab icon) is one `FileUpload` (purposes `brand_logo_light`,
 * `brand_logo_dark`, `brand_tab_icon`: an SVG or a PNG of at most 2 MB, checked here before sending and
 * by the server, which also scans it). The clean file comes back as a `fileId` and the draft keeps the
 * file (`BrandValues.logo[slot].fileId`), not just its name. The page draws the preview, the email and
 * the report letterhead from the bytes of that file: they come through a signed link into a blob this
 * page holds (`useFilePreview`), never the link itself. A logo is never recoloured, stretched, cropped
 * or shadowed. A logo smaller than 24 px on a side is said to be too small.
 */

export const LOGO_SLOTS: readonly BrandLogoSlot[] = ["light", "dark", "tab"];
/** The smallest side of a logo that can be measured, in pixels. */
const MIN_SIDE = 24;

/** The upload purpose of each version. */
const PURPOSE: Record<BrandLogoSlot, UploadPurpose> = {
  light: "brand_logo_light",
  dark: "brand_logo_dark",
  tab: "brand_tab_icon",
};

export type LogoUrls = Partial<Record<BrandLogoSlot, string>>;

/** The preview of each version the draft holds, from the file's own bytes (a blob of this page). */
export function useLogoUrls(logo: BrandValues["logo"]): LogoUrls {
  const light = useFilePreview(logo?.light?.fileId);
  const dark = useFilePreview(logo?.dark?.fileId);
  const tab = useFilePreview(logo?.tab?.fileId);
  return {
    ...(light.url ? { light: light.url } : {}),
    ...(dark.url ? { dark: dark.url } : {}),
    ...(tab.url ? { tab: tab.url } : {}),
  };
}

/**
 * The authority's mark where a surface draws it: the chosen file for the preview's mode, or the
 * initials tile while there is none (a file made for light backgrounds is not put on a dark one).
 */
export function LogoMark({
  urls,
  mode,
  initials,
  size = "md",
  tone = "brand",
}: {
  urls: LogoUrls;
  mode: Mode;
  initials: string;
  size?: "sm" | "md" | "lg";
  tone?: "default" | "brand" | "brand-reversed";
}) {
  const url = mode === "dark" ? urls.dark : urls.light;
  if (!url) return <OrgTile initials={initials || "?"} size={size} tone={tone} />;
  return (
    <img
      alt=""
      className={clsx(
        "shrink-0 object-contain",
        size === "sm" && "h-6 max-w-24",
        size === "md" && "h-8 max-w-32",
        size === "lg" && "h-14 max-w-48",
      )}
      src={url}
    />
  );
}

function Slot({
  slot,
  file,
  url,
  initials,
  canEdit,
  onChange,
  invalid,
}: {
  slot: BrandLogoSlot;
  file: BrandLogoFile | undefined;
  url: string | undefined;
  initials: string;
  canEdit: boolean;
  onChange: (slot: BrandLogoSlot, file: FileRef | null) => void;
  /** The server refused this file when the draft was saved. */
  invalid: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [small, setSmall] = useState(false);
  const label = t(`oversight.settings.brand.logo.${slot}`);
  const tone = slot === "dark" ? "dark" : "light";
  return (
    <li className="space-y-2 rounded-control border border-separator p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={clsx(
            tone,
            "grid h-16 w-40 shrink-0 place-items-center rounded-control border border-separator bg-background p-2 text-foreground",
            slot === "tab" && "w-16",
          )}
          data-theme={tone}
        >
          {url ? (
            <img
              alt=""
              className="max-h-full max-w-full object-contain"
              src={url}
              onLoad={(event) => {
                const { naturalWidth: w, naturalHeight: h } = event.currentTarget;
                // An SVG with no size of its own measures 0: it scales, so it passes.
                setSmall(w > 0 && (w < MIN_SIDE || h < MIN_SIDE));
              }}
            />
          ) : (
            <OrgTile initials={initials || "?"} size={slot === "tab" ? "sm" : "md"} tone="brand" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 text-sm">
          <p className="font-medium">{label}</p>
          {slot === "tab" ? (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.tab.hint")}</p>
          ) : null}
          {file && !canEdit ? (
            <p className="text-xs text-muted">
              <Ltr>{file.name}</Ltr>
              {" · "}
              {t("oversight.settings.brand.logo.size", {
                kb: n(Math.max(1, Math.round(file.bytes / 1000))),
              })}
            </p>
          ) : null}
          {!file ? (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.none")}</p>
          ) : null}
          {file && !file.fileId ? (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.again")}</p>
          ) : null}
        </div>
      </div>
      {canEdit ? (
        <FileUpload
          current={file ? { name: file.name, size: file.bytes } : null}
          label={label}
          purpose={PURPOSE[slot]}
          onChange={(done) => {
            setSmall(false);
            onChange(slot, done);
          }}
        />
      ) : null}
      {small ? (
        <p className="text-xs text-danger" role="alert">
          {t("oversight.settings.brand.logo.error.small")}
        </p>
      ) : null}
      {invalid ? (
        <p className="text-xs text-danger" role="alert">
          {t("oversight.settings.brand.logo.error.type")}
        </p>
      ) : null}
    </li>
  );
}

/** The logo block of the editor: light and dark versions, and the tab icon. */
export function LogoBlock({
  values,
  urls,
  canEdit,
  invalid,
  onChange,
}: {
  values: BrandValues;
  urls: LogoUrls;
  canEdit: boolean;
  /** Slots the server refused at the last save. */
  invalid: readonly BrandLogoSlot[];
  onChange: (logo: BrandValues["logo"]) => void;
}) {
  const { t } = useI18n();
  return (
    <Block title={t("oversight.settings.brand.logo.title")}>
      <ul className="space-y-3">
        {LOGO_SLOTS.map((slot) => (
          <Slot
            key={slot}
            canEdit={canEdit}
            file={values.logo?.[slot]}
            initials={values.markInitials}
            invalid={invalid.includes(slot)}
            slot={slot}
            url={urls[slot]}
            onChange={(s, file) => {
              if (file) {
                onChange({
                  ...values.logo,
                  [s]: { name: file.name, bytes: file.size, fileId: file.fileId },
                });
                return;
              }
              const { [s]: _gone, ...rest } = values.logo ?? {};
              onChange(Object.keys(rest).length ? rest : undefined);
            }}
          />
        ))}
      </ul>
      <p className="text-xs text-muted">{t("oversight.settings.brand.logo.rule")}</p>
    </Block>
  );
}
