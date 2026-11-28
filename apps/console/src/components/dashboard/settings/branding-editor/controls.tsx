import { useMarketingSettings, useReplyToVerification } from "@academorix/api/react";
import type { TenantThemeInputWire } from "@academorix/api";
import {
  parseColor as parseThemeColor,
  toHex,
  type Finding,
  type TenantThemeInput,
} from "@academorix/theming";
import {
  Button,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  Label,
  parseColor,
} from "@heroui/react";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { useMemo } from "react";

import { brandingHealth } from "@/lib/branding-health";
import { useI18n } from "@/lib/i18n";

import { SettingsCard } from "../kit";

export const toWire = (t: TenantThemeInput): TenantThemeInputWire => ({
  logo: { ...t.logo },
  favicon: t.favicon,
  primary: t.primary,
  accent: t.accent,
  radius: t.radius,
  fontId: t.fontId,
  defaultMode: t.defaultMode,
  allowUserMode: t.allowUserMode,
});

/**
 * Which control a finding belongs beside (7.3). There is no corner control any more (the console
 * and Ops draw corners by role; the stored `radius` stays for the academy's public website), so a
 * `radius` finding has no control to sit beside and is shown with the colours.
 */
export function controlOf(
  f: Pick<Finding, "subject">,
): "primary" | "accent" | "fontId" | "defaultMode" | "logo" | "favicon" {
  const s = f.subject;
  if (
    s === "primary" ||
    s === "accent" ||
    s === "fontId" ||
    s === "defaultMode" ||
    s === "logo" ||
    s === "favicon"
  )
    return s;
  // Contrast findings name a token pair (colour roles): the accent family, focus, links, marks,
  // keylines and the segment come from the accent; everything else (the academy family, the band,
  // tinted neutrals) from the main colour.
  return /^token:(accent|focus|link|mark|keyline|segment-foreground)/.test(s)
    ? "accent"
    : "primary";
}

/** V.46 / spec 057 O2: what still stops the academy looking like itself; icon + text, never colour alone. */
export function BrandingHealthCard({
  logo,
  findingCodes,
}: {
  logo: TenantThemeInput["logo"];
  findingCodes: readonly string[];
}) {
  const { t } = useI18n();
  // The email identity lives in marketing settings; without access the email checks are skipped.
  const marketing = useMarketingSettings();
  // The reply-to on academy email is the branding address, used only once confirmed by code.
  const replyTo = useReplyToVerification();
  const checks = brandingHealth({
    logo,
    findingCodes,
    email: marketing.data
      ? { fromName: marketing.data.emailFromName, replyTo: marketing.data.emailReplyTo }
      : null,
    replyToStatus: replyTo.data?.status ?? null,
  });
  const open = checks.filter((c) => !c.ok).length;
  return (
    <SettingsCard
      helper={
        open ? t("theming.health.helper.open", { count: open }) : t("theming.health.helper.done")
      }
      title={t("theming.health.title")}
    >
      <ul className="space-y-2" data-testid="branding-health">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 type-small">
            {c.ok ? (
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            )}
            <span>
              <span className="sr-only">
                {c.ok ? t("theming.health.status.ok") : t("theming.health.status.todo")}
              </span>{" "}
              {t(`theming.health.${c.id}.${c.ok ? "ok" : "todo"}`)}
            </span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

export function FindingList({
  findings,
}: {
  findings: readonly Pick<Finding, "code" | "subject" | "expected" | "mode">[];
}) {
  const { t } = useI18n();
  if (!findings.length) return null;
  return (
    <ul className="mt-2 space-y-1" data-testid="branding-findings">
      {findings.map((f, i) => (
        <li
          key={`${f.code}-${f.subject}-${f.mode ?? ""}-${i}`}
          className="type-small flex gap-1.5 text-muted"
        >
          <span aria-hidden>
            {f.code === "CONTRAST_ADJUSTED" || f.code === "BRAND_TENANT_LINK_DERIVED" ? "ℹ" : "⚠"}
          </span>
          <span>
            {t.dynamic(`theming.finding.${f.code}`, f.code, {
              colour: f.expected ? t.dynamic(`theming.semantic.${f.expected}`, f.expected) : "",
              mode: f.mode ? t(`theming.mode.${f.mode}`) : "",
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ColorControl({
  label,
  description,
  emptyLabel,
  value,
  onChange,
  findings,
  isDisabled,
}: {
  label: string;
  description: string;
  emptyLabel: string;
  value: string | null;
  onChange: (v: string | null) => void;
  findings: readonly Pick<Finding, "code" | "subject" | "expected" | "mode">[];
  isDisabled: boolean;
}) {
  const { t } = useI18n();
  // React Aria colours are sRGB: the hex goes in, the theming core normalises to oklch on save.
  const hex = useMemo(() => {
    if (!value) return null;
    try {
      return parseColor(value.startsWith("#") ? value : toHexSafe(value));
    } catch {
      return null;
    }
  }, [value]);
  return (
    <div className="space-y-2">
      <ColorPicker
        value={hex ?? parseColor("#7f7f7f")}
        onChange={(c) => onChange(c.toString("hex"))}
      >
        <ColorPicker.Trigger className="w-full justify-start gap-3" isDisabled={isDisabled}>
          <ColorSwatch size="lg" />
          <span className="text-start">
            <Label className="block">{label}</Label>
            <span className="type-small block text-muted">
              {value ? hex?.toString("hex") : emptyLabel}
            </span>
          </span>
        </ColorPicker.Trigger>
        <ColorPicker.Popover className="gap-2">
          <ColorArea
            aria-label={label}
            className="max-w-full"
            colorSpace="hsb"
            xChannel="saturation"
            yChannel="brightness"
          >
            <ColorArea.Thumb />
          </ColorArea>
          <ColorSlider aria-label={label} channel="hue" className="px-1" colorSpace="hsb">
            <ColorSlider.Track>
              <ColorSlider.Thumb />
            </ColorSlider.Track>
          </ColorSlider>
        </ColorPicker.Popover>
      </ColorPicker>
      <div className="flex items-end gap-2">
        <ColorField
          // Uncontrolled, re-seeded when the colour changes elsewhere (the picker, a reset).
          key={value ?? "none"}
          aria-label={label}
          className="flex-1"
          defaultValue={hex}
          isDisabled={isDisabled}
          isInvalid={findings.some(
            (f) => f.code.startsWith("BRAND_TENANT_") && f.code !== "BRAND_TENANT_LINK_DERIVED",
          )}
          onChange={(c) => {
            if (c) onChange(c.toString("hex"));
          }}
        >
          <ColorField.Group variant="secondary">
            <ColorField.Input dir="ltr" placeholder="#0E7C66" />
          </ColorField.Group>
        </ColorField>
        {value ? (
          <Button isDisabled={isDisabled} size="sm" variant="ghost" onPress={() => onChange(null)}>
            {t("theming.branding.useDefault")}
          </Button>
        ) : null}
      </div>
      <p className="type-small text-muted">{description}</p>
      <FindingList findings={findings} />
    </div>
  );
}

/** oklch → hex for the picker (stored values are oklch after a save). */
function toHexSafe(v: string): string {
  const c = parseThemeColor(v);
  return c ? toHex({ ...c, alpha: 1 }) : "#7f7f7f";
}
