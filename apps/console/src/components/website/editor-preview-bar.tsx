import type { SiteLocale } from "@academorix/domain";
import { Display, Smartphone } from "@gravity-ui/icons";
import type { SVGProps } from "react";

import { useT } from "@/lib/i18n";

import { EditorSegment } from "./editor-bits";
import type { Device, PreviewSurface } from "./website-model";

/*
 * The bar over the preview (canvas EditorMain `w7-pbar`, ui.md §5d "Preview switcher" and
 * "Device-width preview"): what to preview (Website, Mobile app, Email, Invoice), then on the end
 * side the width (Phone, Tablet, Desktop, icons with their names) and the language being edited
 * (its short mark, the language's name for screen readers). The width shows for the website only;
 * the three samples are drawn at their own size.
 */

const SURFACES = [
  "website",
  "app",
  "email",
  "invoice",
] as const satisfies readonly PreviewSurface[];
const DEVICES = ["phone", "tablet", "desktop"] as const satisfies readonly Device[];

/** The short mark each site language wears in the switch (its own script). */
const LANG_MARK: Record<SiteLocale, string> = { en: "EN", ar: "ع", ru: "RU" };

/** A tablet drawn from the phone glyph, turned on its side. */
function TabletIcon(props: SVGProps<SVGSVGElement>) {
  return <Smartphone {...props} className={`${props.className ?? ""} rotate-90`} />;
}

const DEVICE_ICON = { phone: Smartphone, tablet: TabletIcon, desktop: Display } as const;

export function EditorPreviewBar({
  surface,
  onSurface,
  device,
  onDevice,
  lang,
  locales,
  onLang,
}: {
  surface: PreviewSurface;
  onSurface: (s: PreviewSurface) => void;
  device: Device;
  onDevice: (d: Device) => void;
  lang: SiteLocale;
  locales: readonly SiteLocale[];
  onLang: (l: SiteLocale) => void;
}) {
  const t = useT();
  return (
    <div className="flex min-h-13 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-separator px-4 py-2">
      <EditorSegment<PreviewSurface>
        ariaLabel={t("console.website.surface.label")}
        options={SURFACES.map((id) => ({
          id,
          label: t.dynamic(`console.website.surface.${id}`, id),
        }))}
        value={surface}
        onChange={onSurface}
      />
      <span className="min-w-0 flex-1" />
      {surface === "website" ? (
        <EditorSegment<Device>
          ariaLabel={t("console.website.device.label")}
          options={DEVICES.map((id) => ({
            id,
            icon: DEVICE_ICON[id],
            label: null,
            textValue: t.dynamic(`console.website.device.${id}`, id),
          }))}
          value={device}
          onChange={onDevice}
        />
      ) : null}
      {locales.length > 1 ? (
        <EditorSegment<SiteLocale>
          ariaLabel={t("console.settings.website.language")}
          options={locales.map((id) => ({
            id,
            label: <span lang={id}>{LANG_MARK[id]}</span>,
            textValue: t.dynamic(`console.settings.website.lang.${id}`, id),
          }))}
          value={lang}
          onChange={onLang}
        />
      ) : null}
    </div>
  );
}
