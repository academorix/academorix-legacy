import type { FileRef } from "@academorix/api";
import { useFlag, useLogoUrl } from "@academorix/api/react";
import { ArrowUpFromLine } from "@gravity-ui/icons";
import { Button, Description, Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useI18n } from "@/lib/i18n";
import { slotAddressText, slotHasImage, slotSource, type LogoSlot } from "@/lib/logo-slot";

import { DirtyTick, SettingsCard } from "../kit";
import { CREST_MAX_BYTES, crestAccept } from "./studio-model";

/*
 * The Crest card (ACA-2644, board BrandStudio): the crest for light backgrounds and the one for dark
 * backgrounds side by side, each with ONE drop zone (the shared FileDropzone: drag, click or keyboard,
 * the type and size checked before anything uploads, with the reason in words) and "or an image
 * address" as a quiet second line. A slot that holds an image shows it on its own ground with Replace
 * and Remove; the dark slot without its own crest shows the light one on a pale plate, which is what
 * every dark surface does. The draft holds file ids (`fil_…`) or https addresses, as the theme stores.
 */

const SLOTS: readonly LogoSlot[] = ["light", "dark"];

export function CrestCard({
  value,
  saved,
  isDisabled,
  invalid,
  onChange,
}: {
  value: { light: string | null; dark: string | null };
  saved: { light: string | null; dark: string | null };
  isDisabled: boolean;
  invalid: boolean;
  onChange: (next: { light: string | null; dark: string | null }) => void;
}) {
  const { t } = useI18n();
  const svg = useFlag("branding.svgLogo");
  return (
    <SettingsCard
      action={
        <span className="type-caption text-muted">
          {t(svg ? "console.brand.studio.crest.limitsSvg" : "console.brand.studio.crest.limits")}
        </span>
      }
      title={t("console.brand.studio.crest.title")}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {SLOTS.map((slot) => (
          <CrestSlot
            key={slot}
            dirty={(value[slot] ?? null) !== (saved[slot] ?? null)}
            id={value[slot]}
            invalid={invalid}
            isDisabled={isDisabled}
            lightId={value.light}
            slot={slot}
            svg={svg}
            onChange={(next) => onChange({ ...value, [slot]: next })}
          />
        ))}
      </div>
    </SettingsCard>
  );
}

/**
 * Replace (or Cancel while replacing) and Remove for a slot that holds an image. The accessible name
 * holds the words the button shows (WCAG 2.5.3): "Replace the crest: …" at rest, "Cancel replacing
 * the crest: …" while the drop zone is open.
 */
export function CrestSlotActions({
  name,
  replacing,
  onToggleReplace,
  onRemove,
}: {
  name: string;
  replacing: boolean;
  onToggleReplace: () => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        aria-label={
          replacing
            ? t("console.brand.studio.crest.cancelReplaceA11y", { slot: name })
            : t("console.brand.studio.crest.replaceA11y", { slot: name })
        }
        size="sm"
        variant="secondary"
        onPress={onToggleReplace}
      >
        <ArrowUpFromLine aria-hidden className="size-4" />
        {replacing
          ? t("console.onb.branding.logos.cancel")
          : t("console.onb.branding.logos.replace")}
      </Button>
      <Button
        aria-label={t("console.brand.studio.crest.removeA11y", { slot: name })}
        size="sm"
        variant="danger-soft"
        onPress={onRemove}
      >
        {t("console.onb.branding.logos.remove")}
      </Button>
    </div>
  );
}

function CrestSlot({
  slot,
  id,
  lightId,
  dirty,
  svg,
  isDisabled,
  invalid,
  onChange,
}: {
  slot: LogoSlot;
  id: string | null;
  /** The light crest: the dark slot shows it on a pale plate while it has none of its own. */
  lightId: string | null;
  dirty: boolean;
  svg: boolean;
  isDisabled: boolean;
  invalid: boolean;
  onChange: (next: string | null) => void;
}) {
  const { t } = useI18n();
  const source = slotSource(id);
  const hasImage = slotHasImage(source);
  const url = useLogoUrl(id);
  const borrowed = slot === "dark" && !hasImage ? lightId : null;
  const borrowedUrl = useLogoUrl(borrowed);
  const [ref, setRef] = useState<FileRef | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [typing, setTyping] = useState(source.kind === "url");
  const showDrop = !isDisabled && (!hasImage || replacing);
  const checking = ref?.status === "scanning" || ref?.status === "pending";
  const name = t(`console.brand.studio.crest.on.${slot}`);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="type-small flex items-center gap-1.5 font-semibold">
        {name}
        {dirty ? <DirtyTick /> : null}
      </p>
      {hasImage || borrowedUrl ? (
        <div
          aria-label={t(`console.brand.studio.crest.tile.${slot}`)}
          className={clsx(
            slot,
            "flex h-20 items-center justify-center rounded-surface border border-separator bg-background p-3",
          )}
          role="img"
        >
          {hasImage && url ? (
            <img alt="" className="max-h-full max-w-full object-contain" src={url} />
          ) : borrowedUrl ? (
            // The pale plate: the light crest on a light card, so it stays visible on dark.
            <span className="light flex h-full items-center rounded-control bg-surface p-1.5">
              <img alt="" className="max-h-full max-w-full object-contain" src={borrowedUrl} />
            </span>
          ) : null}
        </div>
      ) : null}
      {hasImage && !isDisabled ? (
        <CrestSlotActions
          name={name}
          replacing={replacing}
          onRemove={() => {
            setReplacing(false);
            onChange(null);
          }}
          onToggleReplace={() => setReplacing((r) => !r)}
        />
      ) : null}
      {showDrop ? (
        <FileDropzone
          accept={crestAccept(svg)}
          allowSvg={svg}
          description={t(
            svg ? "console.brand.studio.crest.limitsSvg" : "console.brand.studio.crest.limits",
          )}
          label={t(`console.brand.studio.crest.upload.${slot}`)}
          maxSizeBytes={CREST_MAX_BYTES}
          purpose="brand_logo"
          value={ref}
          onChange={(f) => {
            setRef(f);
            if (f?.status === "clean") {
              setReplacing(false);
              setRef(null);
              onChange(f.id);
            }
          }}
        />
      ) : null}
      {checking ? (
        <p aria-live="polite" className="type-small text-muted">
          {t("console.onb.branding.logoChecking")}
        </p>
      ) : null}
      {slot === "dark" && !hasImage ? (
        <p className="type-caption text-muted">
          {t(lightId ? "console.brand.studio.crest.plate" : "console.brand.studio.crest.noneYet")}
        </p>
      ) : null}
      {/* "or an image address": a quiet second line, only while the slot holds no upload. */}
      {!isDisabled && source.kind !== "file" ? (
        typing ? (
          <TextField
            isInvalid={invalid}
            value={slotAddressText(source)}
            onChange={(v) => onChange(v.trim() || null)}
          >
            <Label>{t("theming.branding.logo.or")}</Label>
            <Input dir="ltr" inputMode="url" placeholder="https://" /* i18n-ignore: URL scheme */ />
            <Description>{t("console.brand.studio.crest.addressHint")}</Description>
          </TextField>
        ) : (
          <Button
            className="self-start px-0"
            size="sm"
            variant="ghost"
            onPress={() => setTyping(true)}
          >
            {t("theming.branding.logo.or")}
          </Button>
        )
      ) : null}
    </div>
  );
}
