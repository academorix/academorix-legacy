import {
  SITE_BLOCK_LIMITS,
  SITE_LIMITS,
  type SiteLocale,
  type SitePartnerItem,
  type SitePartnersSection,
} from "@academorix/domain";
import { CircleCheck, Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { LangText, ListHead, PlainText, type LangProps } from "./fields";
import { FieldProblem, LastSavedStays, SavedLine } from "./panel-bits";
import { PictogramPicker } from "./panel-pictogram";
import { ImageField } from "./panel-pictures";
import { SortableRows } from "./panel-sortable";
import { partnerProblems } from "./partners-model";
import { arrayMove } from "./website-model";

/*
 * The Partners section's panel (board EditorSectionPartners): the title, the partners as rows you
 * reorder by dragging ("Partners 4 of 12"), and the fields of the one partner being edited under
 * the list: its name (also the logo's description, read out for screen readers), its logo (a
 * picture that shows nobody, from the academy's pictures or uploaded) and an optional link that
 * must be https. Up to `SITE_BLOCK_LIMITS.partnerItems`; the last saved partners stay on the
 * website until a problem is fixed (the editor's save refuses an unnamed partner).
 */

type Props = LangProps & {
  section: SitePartnersSection;
  onChange: (next: SitePartnersSection) => void;
  locales: readonly SiteLocale[];
};

/** The words a partner's link row shows: its host, or "No link". */
function hostOf(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    return new URL(href).host;
  } catch {
    return href;
  }
}

export function PartnersFields({ section: s, onChange, locales, ...lp }: Props) {
  const t = useT();
  const max = SITE_BLOCK_LIMITS.partnerItems;
  const [selected, setSelected] = useState(0);
  const [moved, setMoved] = useState<string | null>(null);
  const items = s.items;
  const at = Math.min(selected, Math.max(0, items.length - 1));
  const it = items[at];
  const nameOf = (p: SitePartnerItem, i: number) =>
    p.name[lp.lang] ||
    p.name[lp.defaultLocale] ||
    t("console.website.blocks.partners.numbered", { n: i + 1 });
  const broken = items.filter((p) => {
    const bad = partnerProblems(p, lp.defaultLocale);
    return bad.name || bad.href;
  }).length;
  const set = (next: SitePartnerItem[]) => onChange({ ...s, items: next });
  const change = (i: number, next: SitePartnerItem) => {
    setMoved(null);
    set(items.map((x, k) => (k === i ? next : x)));
  };
  const itBad = it ? partnerProblems(it, lp.defaultLocale) : null;

  return (
    <div className="grid gap-5">
      {items.length === 0 ? (
        <p className="type-small text-muted">{t("console.website.blocks.partners.empty")}</p>
      ) : null}

      <LangText
        {...lp}
        label={t("console.settings.website.titleOptional")}
        maxLength={SITE_BLOCK_LIMITS.partnerTitle}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />

      <div className="grid gap-2">
        <ListHead
          count={
            broken
              ? t("console.website.blocks.partners.countFix", {
                  n: items.length,
                  max,
                  fix: broken,
                })
              : t("console.website.blocks.partners.count", { n: items.length, max })
          }
          label={t("console.website.blocks.partners.list")}
        />
        <SortableRows
          label={t("console.website.blocks.partners.list")}
          rows={items.map((p, i) => {
            const bad = partnerProblems(p, lp.defaultLocale);
            const host = hostOf(p.href);
            return {
              id: String(i),
              name: nameOf(p, i),
              selected: i === at,
              content: (
                <button
                  className="grid min-h-9 w-full min-w-0 gap-0.5 rounded-(--r-control) px-1.5 py-0.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                  type="button"
                  onClick={() => setSelected(i)}
                >
                  <span
                    className={clsx("type-small truncate font-medium!", bad.name && "text-muted")}
                  >
                    <bdi dir="auto">
                      {bad.name ? t("console.website.blocks.partners.unnamed") : nameOf(p, i)}
                    </bdi>
                  </span>
                  <span className="type-caption truncate text-muted" dir="ltr">
                    {host ?? t("console.website.blocks.partners.noLink")}
                  </span>
                </button>
              ),
              end: (
                <Button
                  isIconOnly
                  aria-label={t("console.settings.website.remove", { name: nameOf(p, i) })}
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setMoved(null);
                    set(items.filter((_, k) => k !== i));
                    setSelected(Math.max(0, i === at ? i - 1 : at > i ? at - 1 : at));
                  }}
                >
                  <TrashBin aria-hidden />
                </Button>
              ),
            };
          })}
          onMove={(id, overId) => {
            const from = Number(id);
            const to = Number(overId);
            set(arrayMove(items, from, to));
            setSelected(at === from ? to : at);
            setMoved(
              t(
                to === 0
                  ? "console.website.blocks.partners.movedFirst"
                  : "console.website.blocks.partners.movedTo",
                {
                  name: nameOf(items[from]!, from),
                  n: to + 1,
                },
              ),
            );
          }}
        />
        <Button
          className="justify-self-start"
          isDisabled={items.length >= max}
          size="sm"
          variant="secondary"
          onPress={() => {
            setMoved(null);
            set([...items, { name: {}, logo: null, href: null }]);
            setSelected(items.length);
          }}
        >
          <Plus aria-hidden />
          {t("console.website.blocks.partners.add")}
        </Button>
        {items.length >= max ? (
          <p className="type-caption text-muted">
            {t("console.website.blocks.partners.atMost", { count: max })}
          </p>
        ) : null}
        {moved ? (
          <p className="type-caption flex items-center gap-1.5 text-muted" role="status">
            <CircleCheck aria-hidden className="size-3.5 shrink-0" />
            {moved}
          </p>
        ) : null}
      </div>

      {it ? (
        <div className="grid gap-4" role="group" aria-label={nameOf(it, at)}>
          <LangText
            {...lp}
            isRequired
            help={itBad?.name ? undefined : t("console.website.blocks.partners.nameHelp")}
            label={t("console.website.blocks.partners.name")}
            maxLength={SITE_BLOCK_LIMITS.partnerName}
            value={it.name}
            onChange={(name) => change(at, { ...it, name })}
          />
          {itBad?.name ? (
            <FieldProblem>{t("console.website.blocks.partners.nameMissing")}</FieldProblem>
          ) : null}
          <ImageField
            {...lp}
            crumb={t("console.website.kind.partners")}
            help={t("console.website.blocks.partners.logoHelp")}
            image={it.logo}
            label={t("console.website.blocks.partners.logo")}
            locales={locales}
            logo={{ name: it.name }}
            onChange={(logo) => change(at, { ...it, logo })}
          />
          {it.logo ? null : (
            <PictogramPicker
              description={t("console.website.blocks.partners.iconHelp")}
              label={t("console.website.blocks.partners.icon")}
              value={it.icon}
              onChange={(icon) => change(at, { ...it, icon })}
            />
          )}
          <PlainText
            help={itBad?.href ? undefined : t("console.website.blocks.partners.hrefHelp")}
            inputMode="url"
            label={t("console.website.blocks.partners.href")}
            maxLength={SITE_LIMITS.url}
            value={it.href ?? ""}
            onChange={(v) => change(at, { ...it, href: v.trim() || null })}
          />
          {itBad?.href ? (
            <FieldProblem>{t("console.website.blocks.partners.hrefHttps")}</FieldProblem>
          ) : null}
        </div>
      ) : null}

      {broken ? (
        <LastSavedStays what={t("console.website.blocks.partners.whatPartners")} />
      ) : (
        <SavedLine state={items.length ? "saved" : "nothing"} />
      )}
    </div>
  );
}
