import { useAdminSports, useAdminStructure } from "@academorix/api/react";
import {
  visitorThemeSwitchOn,
  type SiteDesign,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePreset,
} from "@academorix/domain";
import { CircleInfo, LayoutHeaderCellsLarge } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { ModePreview, Notice, StatusChip } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { TypePairingPicker } from "./editor-extras-type";
import { PictureChoice, Toggle } from "./fields";
import { useSiteTemplates } from "./wording-api";

/*
 * The Design tab (plan §3, §7.3; canvas EditorDesign): the site-only look, for every page. The
 * style (Bold, Clean, Night) and light or dark are picture choices (ui.md "Choosing how something
 * looks"), each with one line that says what the current choice means. Type is one of the vetted
 * pairings (canvas EditorTypeInvoice); colours come from the academy's brand (the Brand tab).
 * The template card shows where the editor passes the current template and a way to change it.
 */

const PRESETS = ["bold", "clean", "night"] as const satisfies readonly SitePreset[];
const MODES = ["system", "light", "dark"] as const satisfies readonly SiteDesign["mode"][];

export interface DesignTemplate {
  /** The template's name ("Multi-branch"). */
  name: string;
  /** What it holds, and why it was suggested. */
  detail: string;
  suggested?: boolean;
}

/**
 * The template card's words for the draft (canvas EditorDesign "Template"): the template's name,
 * the pages it holds in the editor's language ("Home, Branches, a page for each branch, …") and,
 * when it is the one the academy's shape suggests, why. `id` is the template the server stored
 * when Start made the draft (null: the draft was not made from a template, so no card body).
 */
export function useDesignTemplate(
  id: string | null,
  doc: SiteDocumentV2,
  lang: SiteLocale,
): DesignTemplate | null {
  const t = useT();
  const { locale } = useI18n();
  const structure = useAdminStructure();
  const sports = useAdminSports();
  // Which shape the academy has decides what the server suggests; the card names the template the
  // draft was made from with the name the platform gives it (never a word written here).
  let branches = 0;
  const sportKeys = new Set<string>();
  for (const o of structure.data?.organizations ?? [])
    for (const { branch } of o.branches) {
      branches += 1;
      for (const k of branch.sports) sportKeys.add(k);
    }
  const enabled = sports.data?.sports.filter((x) => x.enabled).length ?? 0;
  const shape = { branches, sports: enabled || sportKeys.size };
  const templates = useSiteTemplates(shape, !!id && !!structure.data);
  const known = templates.data?.templates.find((c) => c.key === id) ?? null;
  if (!known) return null;
  const pages: string[] = [];
  for (const p of doc.pages) {
    if (p.hidden) continue;
    pages.push(p.title[lang] || p.title[doc.defaultLocale] || p.path);
    if (p.path === "/branches" && doc.generated?.branch)
      pages.push(t("console.website.design.eachBranch"));
  }
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "unit" }).format(pages);
  const suggested = !!structure.data && templates.data?.suggested === known.key;
  const why = suggested
    ? t.dynamic(`console.website.design.suggestedWhy.${known.layout}`, "", shape)
    : "";
  return {
    name: known.name[lang] || known.name[doc.defaultLocale] || known.name.en || known.key,
    detail: [list ? `${list}.` : "", why].filter(Boolean).join(" "),
    suggested,
  };
}

export function DesignTab({
  design,
  onChange,
  readOnly,
  template,
  onChangeTemplate,
}: {
  design: SiteDesign;
  onChange: (d: SiteDesign) => void;
  readOnly?: boolean;
  /** The site's template, when the editor knows it. */
  template?: DesignTemplate | null;
  /** Opens the template choice (the start dialog); no card without it. */
  onChangeTemplate?: () => void;
}) {
  const t = useT();
  const night = design.preset === "night";
  // Only a site that follows the visitor's device has the control; Night and a fixed mode do not.
  const visitorSwitchUsable = design.mode === "system" && !night;
  return (
    <div className="grid gap-5">
      <PictureChoice<SitePreset>
        fallback="bold"
        help={t.dynamic(`console.website.design.presetHint.${design.preset}`, "")}
        isDisabled={readOnly}
        label={t("console.website.design.preset")}
        options={PRESETS.map((id) => ({
          id,
          label: t.dynamic(`console.website.design.presetName.${id}`, id),
          preview: <PresetPreview preset={id} />,
        }))}
        value={design.preset}
        onChange={(preset) => onChange({ ...design, preset })}
      />
      <PictureChoice<SiteDesign["mode"]>
        fallback="system"
        help={
          night
            ? t("console.website.design.modeHint.night")
            : t.dynamic(`console.website.design.modeHint.${design.mode}`, "")
        }
        isDisabled={readOnly}
        label={t("console.website.design.mode")}
        options={MODES.map((id) => ({
          id,
          label: t.dynamic(`console.website.design.modeName.${id}`, id),
          preview: <ModePreview mode={id} />,
        }))}
        value={design.mode}
        onChange={(mode) => onChange({ ...design, mode })}
      />
      {/* The visitor's own light / dark control (canvas SiteThemeSwitch, the Look panel). */}
      <div className="grid gap-3">
        <Toggle
          help={
            !visitorSwitchUsable
              ? t("console.website.design.visitorSwitchFixed")
              : visitorThemeSwitchOn(design)
                ? t("console.website.design.visitorSwitchOn")
                : t("console.website.design.visitorSwitchOff")
          }
          isDisabled={readOnly || !visitorSwitchUsable}
          isSelected={visitorThemeSwitchOn(design)}
          label={t("console.website.design.visitorSwitch")}
          onChange={(on) => onChange({ ...design, visitorThemeSwitch: on })}
        />
        <Notice kind="info">{t("console.website.design.visitorSwitchNote")}</Notice>
      </div>
      {/* Type pairings (canvas EditorTypeInvoice): vetted heading and text faces, site and emails. */}
      {readOnly ? null : <TypePairingPicker design={design} onChange={onChange} />}
      {onChangeTemplate ? (
        <section aria-labelledby="design-template" className="grid gap-2">
          <h3 className="type-small font-medium!" id="design-template">
            {t("console.website.design.template")}
          </h3>
          <div className="grid gap-2 rounded-(--r-surface) border border-separator bg-surface-secondary p-3">
            {template ? (
              <>
                <span className="flex items-center gap-2">
                  <LayoutHeaderCellsLarge aria-hidden className="size-4 shrink-0" />
                  <span className="type-small min-w-0 flex-1 font-semibold!">{template.name}</span>
                  {template.suggested ? (
                    <StatusChip
                      icon={CircleInfo}
                      label={t("console.website.design.suggested")}
                      tone="success"
                    />
                  ) : null}
                </span>
                <span className="type-caption text-muted">{template.detail}</span>
              </>
            ) : null}
            <Button
              className="justify-self-start"
              isDisabled={readOnly}
              size="sm"
              variant="secondary"
              onPress={onChangeTemplate}
            >
              {t("console.website.design.changeTemplate")}
            </Button>
          </div>
        </section>
      ) : null}
      <p className="type-caption flex items-start gap-2 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("console.website.design.fontsNote")}
      </p>
    </div>
  );
}

/**
 * A token-drawn thumbnail of a preset (decorative): Bold leads with a brand band and slanted
 * bars, Clean is a light page with a thin accent rule, Night is the dark page.
 */
function PresetPreview({ preset }: { preset: SitePreset }) {
  const night = preset === "night";
  const ground = night ? "fill-foreground" : "fill-surface";
  const ink = night ? "fill-surface opacity-60" : "fill-muted opacity-50";
  return (
    <svg
      aria-hidden
      className="block h-auto w-full rtl:-scale-x-100"
      focusable="false"
      viewBox="0 0 120 72"
    >
      <rect className={ground} height={72} width={120} />
      {preset === "bold" ? (
        <>
          <rect className="fill-accent" height={30} width={120} />
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              className="fill-accent-foreground opacity-40"
              height={3}
              transform="skewX(-10)"
              width={18 - i * 4}
              x={14}
              y={9 + i * 6}
            />
          ))}
          <rect className="fill-accent-foreground" height={5} rx={1} width={44} x={44} y={10} />
        </>
      ) : (
        <>
          <rect className="fill-accent" height={2} width={120} y={12} />
          <rect className={ink} height={6} rx={1} width={56} x={10} y={22} />
          <rect className="fill-accent" height={5} rx={1} width={22} x={10} y={32} />
        </>
      )}
      <rect className={ink} height={4} rx={1} width={44} x={10} y={46} />
      <rect className={ink} height={4} rx={1} width={36} x={62} y={46} />
      <rect className={ink} height={4} rx={1} width={30} x={10} y={56} />
    </svg>
  );
}
