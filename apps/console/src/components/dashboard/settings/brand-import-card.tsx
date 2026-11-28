import { isApiError, type BrandImportProposalWire } from "@academorix/api";
import { useBrandImportLogo, useBrandImportPreview, useFlag } from "@academorix/api/react";
import type { TenantThemeInput } from "@academorix/theming";
import { CircleCheck, Globe } from "@gravity-ui/icons";
import { Button, ColorSwatch, Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { StatusChip } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import {
  brandImportChoices,
  brandImportPatch,
  cleanWebsite,
  type BrandImportChoices,
  type BrandImportField,
} from "@/lib/brand-import";
import { useI18n } from "@/lib/i18n";
import { THEME_DEFS } from "@/lib/theme-defs";

import { SettingsCard } from "./kit";

/*
 * "Start from your website" on Settings → Branding (plan ai-full-scope §11; board BrandStudio, ACA-2644;
 * flag `branding.import.contextDev`, off everywhere — off, the card is not shown). The academy's
 * public website is read as a PROPOSAL (`useBrandImportPreview`): what it finds goes into the page's
 * DRAFT, never saved here, so the live sample shows it at once and the save bar saves it with the rest.
 * Each find is a toggle ("Deep blue · used as main colour" / "not used"); turning one off puts the
 * saved value back. A kept logo is first copied into the academy's own files BY THE SERVER
 * (`useBrandImportLogo`; safety finding #26: the browser never opens the provider's logo address).
 * Not an AI feature (a brand lookup), so it carries no AI mark. Colours carry their hex value, never
 * colour alone.
 */

const FIELDS: readonly BrandImportField[] = ["logo", "primary", "accent", "font"];

type Patch = Partial<Pick<TenantThemeInput, "primary" | "accent" | "fontId">> & {
  logoLight?: string | null;
};

/** The draft fields one find sets when kept, or puts back (the saved value) when not. */
function patchFor(
  field: BrandImportField,
  keep: boolean,
  choices: BrandImportChoices,
  logoFileId: string | null,
  saved: TenantThemeInput,
): Patch {
  const kept = brandImportPatch(choices, new Set([field]), logoFileId);
  switch (field) {
    case "logo":
      return { logoLight: keep ? (kept.logoLight ?? saved.logo.light) : saved.logo.light };
    case "primary":
      return { primary: keep ? (kept.primary ?? saved.primary) : saved.primary };
    case "accent":
      return { accent: keep ? (kept.accent ?? saved.accent) : saved.accent };
    case "font":
      return { fontId: keep ? (kept.fontId ?? saved.fontId) : saved.fontId };
  }
}

export function BrandImportCard({
  saved,
  canEdit,
  onApply,
}: {
  /** The saved theme: what a find that is turned off goes back to. */
  saved: TenantThemeInput;
  canEdit: boolean;
  /** Puts the kept finds into the page's draft. */
  onApply: (patch: Patch) => void;
}) {
  const { t } = useI18n();
  const on = useFlag("branding.import.contextDev");
  const preview = useBrandImportPreview();
  const copyLogo = useBrandImportLogo();
  const [website, setWebsite] = useState("");
  const [proposal, setProposal] = useState<BrandImportProposalWire | null>(null);
  const [keep, setKeep] = useState<ReadonlySet<BrandImportField>>(new Set());
  const [logoFileId, setLogoFileId] = useState<string | null>(null);
  if (!on || !canEdit) return null;

  const choices = proposal ? brandImportChoices(proposal, THEME_DEFS.fonts.list) : null;
  const offered = choices
    ? FIELDS.filter((f) => (f === "font" ? choices.fontId : choices[f]) !== null)
    : [];

  /** The server copies the website's logo into the academy's files; null when it couldn't. */
  const copiedLogo = async (domain: string): Promise<string | null> => {
    try {
      return (await copyLogo.mutateAsync({ website: domain })).fileId;
    } catch {
      return null;
    }
  };

  const read = () => {
    const w = cleanWebsite(website);
    if (!w) return;
    preview.mutate(
      { website: w },
      {
        onSuccess: async (p) => {
          const c = brandImportChoices(p, THEME_DEFS.fonts.list);
          const logo = c.logo ? await copiedLogo(p.domain) : null;
          if (c.logo && !logo) notify.warning(t("console.branding.import.logoNotCopied"));
          const found = FIELDS.filter((f) =>
            f === "logo" ? logo !== null : (f === "font" ? c.fontId : c[f]) !== null,
          );
          setProposal(p);
          setLogoFileId(logo);
          setKeep(new Set(found));
          onApply(
            found.reduce<Patch>((acc, f) => ({ ...acc, ...patchFor(f, true, c, logo, saved) }), {}),
          );
        },
        onError: (e) =>
          notify.danger(
            isApiError(e, "not_found") ? t("console.branding.import.unavailable") : e.message,
          ),
      },
    );
  };

  const toggle = (f: BrandImportField) => {
    if (!choices) return;
    const next = !keep.has(f);
    setKeep((k) => {
      const n = new Set(k);
      if (next) n.add(f);
      else n.delete(f);
      return n;
    });
    onApply(patchFor(f, next, choices, logoFileId, saved));
  };

  const valueOf = (f: BrandImportField): string =>
    !choices
      ? ""
      : f === "font"
        ? (THEME_DEFS.fonts.list.find((x) => x.id === choices.fontId)?.label ?? "")
        : f === "logo"
          ? (proposal?.domain ?? "")
          : (choices[f] ?? "");

  return (
    <SettingsCard
      action={<span className="type-caption text-muted">{t("console.brand.studio.optional")}</span>}
      title={t("console.brand.studio.import.title")}
    >
      <div className="flex flex-wrap items-end gap-3">
        <TextField className="min-w-60 flex-1" name="website" value={website} onChange={setWebsite}>
          <Label>{t("console.brand.studio.import.website")}</Label>
          <Input dir="ltr" inputMode="url" placeholder={t("console.branding.import.placeholder")} />
        </TextField>
        <Button
          isDisabled={!cleanWebsite(website)}
          isPending={preview.isPending || copyLogo.isPending}
          variant="secondary"
          onPress={read}
        >
          <Globe aria-hidden className="size-4" />
          {proposal ? t("console.brand.studio.import.again") : t("console.branding.import.read")}
        </Button>
      </div>
      {proposal && choices ? (
        <div aria-live="polite" className="mt-3 space-y-3" data-testid="brand-import-proposal">
          {offered.length ? (
            <>
              <p className="flex flex-wrap items-center gap-2">
                <StatusChip
                  icon={CircleCheck}
                  label={t("console.brand.studio.import.found", { count: offered.length })}
                  tone="success"
                />
                <span className="type-small text-muted">
                  {t("console.brand.studio.import.keep")}
                </span>
              </p>
              <ul className="flex flex-wrap gap-2">
                {offered.map((f) => {
                  const kept = keep.has(f);
                  return (
                    <li key={f}>
                      <Button
                        aria-pressed={kept}
                        className={clsx(
                          "h-auto min-h-8 gap-2 py-1",
                          kept &&
                            "bg-accent-soft font-semibold! text-accent-soft-foreground shadow-[inset_0_0_0_1px_var(--lit-edge)]",
                        )}
                        size="sm"
                        variant="outline"
                        onPress={() => toggle(f)}
                      >
                        {f === "primary" || f === "accent" ? (
                          <span aria-hidden className="inline-flex">
                            <ColorSwatch color={valueOf(f)} size="sm" />
                          </span>
                        ) : null}
                        <span dir="auto">
                          {t(`console.brand.studio.import.find.${f}.${kept ? "used" : "unused"}`, {
                            value: valueOf(f),
                          })}
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="type-small text-muted">{t("console.branding.import.nothing")}</p>
          )}
        </div>
      ) : null}
    </SettingsCard>
  );
}
