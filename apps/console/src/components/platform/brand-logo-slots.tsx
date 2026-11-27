import type { FileRef } from "@academorix/api";
import { useFlag, useLogoUrl } from "@academorix/api/react";
import { TriangleExclamation } from "@gravity-ui/icons";
import { Button, Description, Input, Label, TextField } from "@heroui/react";
import { useId, useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/lib/i18n";
import {
  analyseLogo,
  LOGO_ACCEPT,
  LOGO_ACCEPT_SVG,
  logoReads,
  slotAddressText,
  slotHasImage,
  slotSource,
  type LogoLook,
  type LogoSlot,
} from "@/lib/logo-slot";

/*
 * The academy's logo: two clearly named slots, "for light backgrounds" and "for dark backgrounds
 * (optional)", which is what the theme stores (`logo.light` / `logo.dark`) and what every surface
 * reads per mode (one logo serves both modes when the other slot is empty). Each slot previews its
 * logo on a small light tile and a small dark tile side by side, so the owner sees at once whether
 * it stays visible. The pixel guess only decides which slot a first upload lands in; it can be
 * moved. A logo that would vanish on a tile it is used on gets a gentle note, never an error.
 */

const SLOTS = ["light", "dark"] as const;
const other = (s: LogoSlot): LogoSlot => (s === "light" ? "dark" : "light");

export interface BrandLogoValue {
  light: string | null;
  dark: string | null;
}

export function BrandLogoSlots({
  value,
  onChange,
  onBusyChange,
  heading,
  isDisabled,
  allowAddress,
  invalid,
  notes,
  hint,
  stacked,
}: {
  /** One slot under the other (a narrow column, the Website editor's Brand tab). Opt in. */
  stacked?: boolean;
  /** The saved ids (`fil_…`) or https addresses: the slots always show what is stored. */
  value: BrandLogoValue;
  onChange: (next: BrandLogoValue) => void;
  /** True while a file is uploading or being scanned (hold Continue). */
  onBusyChange?: (busy: boolean) => void;
  /** The group's visible heading. Default: "Logo". `null`: none (the page already has a card title). */
  heading?: string | null;
  /** Read-only viewers: nothing can be replaced, removed or typed. */
  isDisabled?: boolean;
  /** Also offer "or an image address" (https) in a slot that holds no upload. */
  allowAddress?: boolean;
  /** Mark the address boxes invalid (a finding names the logo). */
  invalid?: boolean;
  /** A short note under a slot (for example "Dark mode uses the light logo."). */
  notes?: Partial<Record<LogoSlot, string>>;
  /** The line under the upload field. Default is the onboarding wording. */
  hint?: string;
}) {
  const t = useT();
  const headingId = useId();
  const [busy, setBusy] = useState<Record<LogoSlot, boolean>>({ light: false, dark: false });
  const [looks, setLooks] = useState<Record<LogoSlot, LogoLook | null>>({
    light: null,
    dark: null,
  });
  // The slot the first upload was placed in because of its pixels (so the note can say so).
  const [placed, setPlaced] = useState<LogoSlot | null>(null);

  const setSlotBusy = (slot: LogoSlot, b: boolean) => {
    const next = { ...busy, [slot]: b };
    setBusy(next);
    onBusyChange?.(next.light || next.dark);
  };

  function uploaded(slot: LogoSlot, id: string) {
    const first = !value.light && !value.dark;
    const guess = looks[slot]?.slot;
    const target = first && guess && guess !== slot ? guess : slot;
    setPlaced(first && target !== slot ? target : null);
    onChange({ ...value, [target]: id });
  }

  const move = (from: LogoSlot) => {
    onChange({ ...value, [from]: value[other(from)], [other(from)]: value[from] });
    setPlaced(null);
  };

  const count = Number(Boolean(value.light)) + Number(Boolean(value.dark));
  return (
    <section
      aria-label={heading === null ? t("console.onb.branding.logo") : undefined}
      aria-labelledby={heading === null ? undefined : headingId}
      className="space-y-3"
    >
      {heading === null ? null : (
        <h2 className="type-label" id={headingId}>
          {heading ?? t("console.onb.branding.logo")}
        </h2>
      )}
      <div className={stacked ? "grid gap-4" : "grid gap-4 sm:grid-cols-2"}>
        {SLOTS.map((slot) => (
          <LogoSlotCard
            key={slot}
            allowAddress={allowAddress}
            hint={hint}
            id={value[slot]}
            invalid={invalid}
            isDisabled={isDisabled}
            look={looks[slot]}
            note={notes?.[slot]}
            otherEmpty={!value[other(slot)]}
            slot={slot}
            onBusy={(b) => setSlotBusy(slot, b)}
            onLook={(look) => setLooks((cur) => ({ ...cur, [slot]: look }))}
            onAddress={(next) => {
              setPlaced(null);
              onChange({ ...value, [slot]: next });
            }}
            onRemove={() => {
              setPlaced(null);
              onChange({ ...value, [slot]: null });
            }}
            onUploaded={(id) => uploaded(slot, id)}
          />
        ))}
      </div>
      {placed && !isDisabled ? (
        <p className="type-small flex flex-wrap items-center gap-2 text-muted" role="status">
          <span>
            {t(`console.onb.branding.logoLooks.${placed}`)}{" "}
            {t("console.onb.branding.logos.guessed")}
          </span>
          <Button size="sm" variant="ghost" onPress={() => move(placed)}>
            {t(`console.onb.branding.logos.moveTo.${other(placed)}`)}
          </Button>
        </p>
      ) : null}
      <p className="type-small text-muted">
        {count === 1
          ? t("console.onb.branding.logos.single")
          : count === 2
            ? t("console.onb.branding.logos.both")
            : t("console.onb.branding.logos.none")}
      </p>
    </section>
  );
}

function LogoSlotCard({
  slot,
  id,
  look,
  otherEmpty,
  isDisabled,
  allowAddress,
  invalid,
  note,
  hint,
  onUploaded,
  onAddress,
  onRemove,
  onBusy,
  onLook,
}: {
  slot: LogoSlot;
  id: string | null;
  look: LogoLook | null;
  otherEmpty: boolean;
  isDisabled?: boolean;
  allowAddress?: boolean;
  invalid?: boolean;
  note?: string;
  hint?: string;
  onUploaded: (id: string) => void;
  onAddress: (next: string | null) => void;
  onRemove: () => void;
  onBusy: (busy: boolean) => void;
  onLook: (look: LogoLook | null) => void;
}) {
  const t = useT();
  const svg = useFlag("branding.svgLogo");
  const source = slotSource(id);
  const hasImage = slotHasImage(source);
  const url = useLogoUrl(id);
  const [ref, setRef] = useState<FileRef | null>(null);
  const [replacing, setReplacing] = useState(false);
  const checking = ref?.status === "scanning" || ref?.status === "pending";
  const showDrop = !isDisabled && (!hasImage || replacing);
  const reads = look ? logoReads(look.mean) : null;
  // A logo is seen on the tile of its own slot, and on the other one when that slot is empty.
  const used = (tile: LogoSlot) => tile === slot || otherEmpty;

  return (
    <div className="space-y-2 rounded-surface border border-separator p-3">
      <p className="type-label">{t(`console.onb.branding.logos.${slot}`)}</p>
      {hasImage ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {SLOTS.map((tile) => (
              <div key={tile} className="space-y-1">
                <div
                  aria-label={t(`console.onb.branding.logos.on.${tile}`)}
                  className={`${tile} flex h-16 items-center justify-center rounded-surface border border-separator bg-background p-2`}
                  role="img"
                >
                  {url ? (
                    <img alt="" className="max-h-full max-w-full object-contain" src={url} />
                  ) : null}
                </div>
                <p className="type-caption text-muted">
                  {t(`console.onb.branding.logos.on.${tile}`)}
                </p>
                {reads && !reads[tile] && used(tile) ? (
                  <p className="type-caption flex gap-1 text-warning" role="status">
                    <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    <span>{t(`console.onb.branding.logos.hard.${tile}`)}</span>
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          {isDisabled ? null : (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onPress={() => setReplacing((r) => !r)}>
                {replacing
                  ? t("console.onb.branding.logos.cancel")
                  : t("console.onb.branding.logos.replace")}
              </Button>
              <Button size="sm" variant="ghost" onPress={onRemove}>
                {t("console.onb.branding.logos.remove")}
              </Button>
            </div>
          )}
        </>
      ) : null}
      {showDrop ? (
        <FileDropzone
          accept={svg ? LOGO_ACCEPT_SVG : LOGO_ACCEPT}
          allowSvg={svg}
          description={
            svg
              ? t("theming.branding.logo.acceptsSvg")
              : (hint ?? t("console.onb.branding.logoHint"))
          }
          label={t(`console.onb.branding.logos.add.${slot}`)}
          purpose="brand_logo"
          value={ref}
          onBusyChange={onBusy}
          onChange={(f) => {
            setRef(f);
            if (f?.status === "clean") {
              setReplacing(false);
              setRef(null);
              onUploaded(f.id);
            }
          }}
          onPreviewChange={(u) => {
            if (u) void analyseLogo(u).then(onLook);
          }}
        />
      ) : null}
      {checking ? (
        <p aria-live="polite" className="type-small text-muted">
          {t("console.onb.branding.logoChecking")}
        </p>
      ) : null}
      {allowAddress && source.kind !== "file" ? (
        <AddressField
          invalid={invalid}
          isDisabled={isDisabled}
          value={slotAddressText(source)}
          onChange={onAddress}
        />
      ) : null}
      {note ? <p className="type-caption text-muted">{note}</p> : null}
    </div>
  );
}

/**
 * "or an image address": only offered while the slot holds no upload, so typing here can never
 * hide or blank an uploaded file (Replace or Remove it first).
 */
function AddressField({
  value,
  onChange,
  isDisabled,
  invalid,
  description,
}: {
  value: string;
  onChange: (next: string | null) => void;
  isDisabled?: boolean;
  invalid?: boolean;
  description?: string;
}) {
  const t = useT();
  return (
    <TextField
      isDisabled={isDisabled}
      isInvalid={invalid}
      value={value}
      onChange={(v) => onChange(v.trim() || null)}
    >
      <Label>{t("theming.branding.logo.or")}</Label>
      <Input dir="ltr" inputMode="url" placeholder="https://" /* i18n-ignore: URL scheme */ />
      <Description>{description ?? t("theming.branding.logo.hint")}</Description>
    </TextField>
  );
}

/**
 * The browser tab icon: one slot driven by the saved id, shown on a light and a dark tile at tab
 * size, with Replace and Remove, and the same "or an image address" option as the logo.
 */
export function BrandIconSlot({
  value,
  onChange,
  isDisabled,
  allowAddress,
  invalid,
  hint,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  isDisabled?: boolean;
  allowAddress?: boolean;
  invalid?: boolean;
  hint?: string;
}) {
  const t = useT();
  const svg = useFlag("branding.svgLogo");
  const source = slotSource(value);
  const hasImage = slotHasImage(source);
  const url = useLogoUrl(value);
  const [ref, setRef] = useState<FileRef | null>(null);
  const [replacing, setReplacing] = useState(false);
  const checking = ref?.status === "scanning" || ref?.status === "pending";
  const showDrop = !isDisabled && (!hasImage || replacing);
  return (
    <div className="space-y-2 rounded-surface border border-separator p-3">
      <p className="type-label">{t("theming.branding.favicon.title")}</p>
      {hasImage ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {SLOTS.map((tile) => (
              <div key={tile} className="space-y-1">
                <div
                  aria-label={t(`console.onb.branding.logos.on.${tile}`)}
                  className={`${tile} flex h-12 items-center justify-center rounded-surface border border-separator bg-background p-2`}
                  role="img"
                >
                  {url ? <img alt="" className="size-8 object-contain" src={url} /> : null}
                </div>
                <p className="type-caption text-muted">
                  {t(`console.onb.branding.logos.on.${tile}`)}
                </p>
              </div>
            ))}
          </div>
          {isDisabled ? null : (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onPress={() => setReplacing((r) => !r)}>
                {replacing
                  ? t("console.onb.branding.logos.cancel")
                  : t("console.onb.branding.logos.replace")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  setReplacing(false);
                  onChange(null);
                }}
              >
                {t("console.onb.branding.logos.remove")}
              </Button>
            </div>
          )}
        </>
      ) : null}
      {showDrop ? (
        <FileDropzone
          accept={svg ? LOGO_ACCEPT_SVG : LOGO_ACCEPT}
          allowSvg={svg}
          description={svg ? t("theming.branding.logo.acceptsSvg") : hint}
          label={t("theming.branding.favicon.add")}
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
      {allowAddress && source.kind !== "file" ? (
        <AddressField
          invalid={invalid}
          isDisabled={isDisabled}
          value={slotAddressText(source)}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}
