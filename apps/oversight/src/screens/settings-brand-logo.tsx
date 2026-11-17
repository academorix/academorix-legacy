import {
  BRAND_LOGO_EXTENSIONS,
  BRAND_LOGO_MAX_BYTES,
  type BrandLogoFile,
  type BrandLogoSlot,
  type BrandValues,
} from "@academorix/oversight-api";
import { ArrowUpFromLine } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";

import { OrgTile } from "@/components/kit";
import { Block, Ltr } from "@/components/settings/parts";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Mode } from "@/lib/theme";

/*
 * Settings, brand: the logo files (design canvas, boards CcBrandSetupP1 and P2). A sample: a
 * chosen SVG or PNG is shown by the page itself (an object URL held in this editor's memory),
 * in the live preview and on the email and report letterheads, from the unsaved draft. Nothing is
 * uploaded and no file is stored anywhere: the draft keeps only each file's name and size
 * (`BrandValues.logo`), so after the page is closed or reloaded the mark is the initials again
 * until the file is chosen again. A logo is never recoloured, stretched, cropped or shadowed.
 */

export const LOGO_SLOTS: readonly BrandLogoSlot[] = ["light", "dark", "tab"];
/** The smallest side of a logo that can be measured, in pixels. */
const MIN_SIDE = 24;

export type LogoUrls = Partial<Record<BrandLogoSlot, string>>;

type Problem = "type" | "size" | "small" | "read";

/** The object URLs of the files chosen in this editor, and what to do with each. */
export function useLogoUrls() {
  const [urls, setUrls] = useState<LogoUrls>({});
  const live = useRef<LogoUrls>({});
  useEffect(() => {
    live.current = urls;
  }, [urls]);
  useEffect(
    () => () => {
      for (const url of Object.values(live.current)) URL.revokeObjectURL(url);
    },
    [],
  );
  const put = useCallback((slot: BrandLogoSlot, file: File) => {
    const url = URL.createObjectURL(file);
    setUrls((all) => {
      if (all[slot]) URL.revokeObjectURL(all[slot]);
      return { ...all, [slot]: url };
    });
  }, []);
  const drop = useCallback((slot: BrandLogoSlot) => {
    setUrls((all) => {
      if (all[slot]) URL.revokeObjectURL(all[slot]);
      const { [slot]: _gone, ...rest } = all;
      return rest;
    });
  }, []);
  return { urls, put, drop };
}

/** Whether the file is a logo this sample takes: by name and size, then by what it measures. */
function check(file: File): Promise<Problem | null> {
  const name = file.name.toLowerCase();
  if (!BRAND_LOGO_EXTENSIONS.some((ext) => name.endsWith(ext))) return Promise.resolve("type");
  if (file.size < 1 || BRAND_LOGO_MAX_BYTES < file.size) return Promise.resolve("size");
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.addEventListener("load", () => {
      URL.revokeObjectURL(url);
      // An SVG with no size of its own measures 0: it scales, so it passes.
      const small =
        image.naturalWidth > 0 && (image.naturalWidth < MIN_SIDE || image.naturalHeight < MIN_SIDE);
      resolve(small ? "small" : null);
    });
    image.addEventListener("error", () => {
      URL.revokeObjectURL(url);
      resolve("read");
    });
    image.src = url;
  });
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
  onPick,
  onRemove,
  invalid,
}: {
  slot: BrandLogoSlot;
  file: BrandLogoFile | undefined;
  url: string | undefined;
  initials: string;
  canEdit: boolean;
  onPick: (slot: BrandLogoSlot, file: File) => void;
  onRemove: (slot: BrandLogoSlot) => void;
  /** The server refused this file when the draft was saved. */
  invalid: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [problem, setProblem] = useState<Problem | null>(null);
  const label = t(`oversight.settings.brand.logo.${slot}`);
  const pick = async (chosen: File | null | undefined) => {
    if (!chosen) return;
    const found = await check(chosen);
    setProblem(found);
    if (!found) onPick(slot, chosen);
  };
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
            <img alt="" className="max-h-full max-w-full object-contain" src={url} />
          ) : (
            <OrgTile initials={initials || "?"} size={slot === "tab" ? "sm" : "md"} tone="brand" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 text-sm">
          <p className="font-medium">{label}</p>
          {slot === "tab" ? (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.tab.hint")}</p>
          ) : null}
          {file ? (
            <p className="text-xs text-muted">
              <Ltr>{file.name}</Ltr>
              {" · "}
              {t("oversight.settings.brand.logo.size", {
                kb: n(Math.max(1, Math.round(file.bytes / 1000))),
              })}
            </p>
          ) : (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.none")}</p>
          )}
          {file && !url ? (
            <p className="text-xs text-muted">{t("oversight.settings.brand.logo.again")}</p>
          ) : null}
        </div>
        {canEdit && file ? (
          <Button
            aria-label={t("oversight.settings.brand.logo.removeNamed", { version: label })}
            size="sm"
            variant="ghost"
            onPress={() => {
              setProblem(null);
              onRemove(slot);
            }}
          >
            {t("oversight.settings.brand.logo.remove")}
          </Button>
        ) : null}
      </div>
      {canEdit ? (
        <DropZone.Root>
          <DropZone.Area
            aria-label={t("oversight.settings.brand.logo.drop", { version: label })}
            onDrop={async (event) => {
              const item = event.items.find((i) => i.kind === "file");
              if (item && "getFile" in item) await pick(await item.getFile());
            }}
          >
            <DropZone.Icon>
              <ArrowUpFromLine aria-hidden className="size-5" />
            </DropZone.Icon>
            <DropZone.Label>
              {t("oversight.settings.brand.logo.drop", { version: label })}
            </DropZone.Label>
            <DropZone.Trigger>
              {file
                ? t("oversight.settings.brand.logo.replace")
                : t("oversight.settings.brand.logo.choose")}
            </DropZone.Trigger>
          </DropZone.Area>
          <DropZone.Input
            accept={BRAND_LOGO_EXTENSIONS.join(",")}
            aria-label={t("oversight.settings.brand.logo.chooseNamed", { version: label })}
            onSelect={(files: FileList) => void pick(files.item(0))}
          />
        </DropZone.Root>
      ) : null}
      {problem || invalid ? (
        <p className="text-xs text-danger" role="alert">
          {t(`oversight.settings.brand.logo.error.${problem ?? "type"}`)}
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
  onPick,
  onDrop,
}: {
  values: BrandValues;
  urls: LogoUrls;
  canEdit: boolean;
  /** Slots the server refused at the last save. */
  invalid: readonly BrandLogoSlot[];
  onChange: (logo: BrandValues["logo"]) => void;
  onPick: (slot: BrandLogoSlot, file: File) => void;
  onDrop: (slot: BrandLogoSlot) => void;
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
            onPick={(s, file) => {
              onPick(s, file);
              onChange({ ...values.logo, [s]: { name: file.name, bytes: file.size } });
            }}
            onRemove={(s) => {
              onDrop(s);
              const { [s]: _gone, ...rest } = values.logo ?? {};
              onChange(Object.keys(rest).length ? rest : undefined);
            }}
          />
        ))}
      </ul>
      <p className="text-xs text-muted">{t("oversight.settings.brand.logo.rule")}</p>
      <p className="text-xs text-muted">{t("oversight.settings.brand.logo.sample")}</p>
    </Block>
  );
}
