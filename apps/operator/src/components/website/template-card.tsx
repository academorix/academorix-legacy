import {
  Archive,
  ArrowDownToLine,
  Box,
  Check,
  CircleCheck,
  Copy,
  Ellipsis,
  Pencil,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label } from "@heroui/react";
import type { SiteTemplateColour } from "@academorix/domain";
import type { CSSProperties } from "react";

import { useI18n } from "@/lib/i18n";

import { Tag } from "./controls";
import { listJoin } from "@/lib/list-join";
import { sportLabel } from "@/lib/sport-label";
import { shortDay } from "@/lib/website-dates";
import { sectionsLine, TEMPLATE_TINTS, type TemplateCard as Card } from "@/lib/templates-view";
import { WORD_LOCALES } from "@/lib/words-text";

/*
 * One starter template as a card (board OpsStarterTemplates): a miniature of the page it starts,
 * its name and status, the sports it suits, the sections it places, the languages that are ready,
 * the version and how many academies were made from it. The buttons follow the status: a live
 * template can be edited or given a new version, a draft is edited or published, a retired one
 * shows its versions or comes back. A retired card is greyed and says Retired in words.
 */

export interface CardActions {
  onEdit: (c: Card) => void;
  onNewVersion: (c: Card) => void;
  onPublish: (c: Card) => void;
  onVersions: (c: Card) => void;
  onBringBack: (c: Card) => void;
  onRetire: (c: Card) => void;
  onCopy: (c: Card) => void;
  onExport: (c: Card) => void;
}

/**
 * A drawn miniature of the starting page (board: a light page, its logo and headline in the
 * template's dark ink, buttons, picture and section edges in its colour). Retired: grey.
 */
export function TemplateMini({
  colour,
  retired,
  label,
}: {
  colour: SiteTemplateColour;
  retired: boolean;
  label: string;
}) {
  const tint = TEMPLATE_TINTS[colour];
  const style = { "--pa": tint.accent, "--pd": tint.ink } as CSSProperties;
  return (
    <div
      aria-label={label}
      className={`flex h-44 flex-col gap-2 bg-[#eef1ea] px-3 py-2.5 ${retired ? "opacity-70 grayscale" : ""}`}
      role="img"
      style={style}
    >
      <div className="flex h-[18px] flex-none items-center gap-2">
        <span className="size-3.5 rounded-[4px] bg-(--pd)" />
        <span className="h-[5px] w-[30px] rounded-[3px] bg-[#b9c1b0]" />
        <span className="h-[5px] w-[30px] rounded-[3px] bg-[#b9c1b0]" />
        <span className="h-[5px] w-[30px] rounded-[3px] bg-[#b9c1b0]" />
        <span className="ms-auto h-3 w-11 rounded-[6px] bg-(--pa)" />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_46%] gap-2.5">
        <div className="flex flex-col justify-center gap-[5px]">
          <span className="block h-[9px] w-[92%] rounded-[3px] bg-(--pd)" />
          <span className="block h-[5px] w-[66%] rounded-[3px] bg-[#8c967f]" />
          <span className="mt-1 block h-3.5 w-[58px] rounded-[7px] bg-(--pa)" />
        </div>
        <span className="block rounded-[8px] bg-(--pa)" />
      </div>
      <div className="grid h-[26px] flex-none grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <span key={i} className="rounded-[6px] bg-white shadow-[inset_0_-3px_0_var(--pa)]" />
        ))}
      </div>
    </div>
  );
}

export function StatusChip({ status }: { status: Card["status"] }) {
  const { t } = useI18n();
  return status === "live" ? (
    <Chip color="success" size="sm" variant="soft">
      <CircleCheck aria-hidden className="size-3" />
      <Chip.Label>{t("ops.templates.status.live")}</Chip.Label>
    </Chip>
  ) : status === "draft" ? (
    <Chip size="sm" variant="soft">
      <Pencil aria-hidden className="size-3" />
      <Chip.Label>{t("ops.templates.status.draft")}</Chip.Label>
    </Chip>
  ) : (
    <Chip size="sm" variant="secondary">
      <Box aria-hidden className="size-3" />
      <Chip.Label>{t("ops.templates.status.retired")}</Chip.Label>
    </Chip>
  );
}

/** "Football, Futsal" as words in this language, or "Any sport". */
export function useSuits() {
  const { t, locale } = useI18n();
  return (sports: readonly string[]): string[] =>
    sports.length === 0
      ? [t("ops.templates.anySport")]
      : sports.length > 3
        ? [t("ops.templates.severalSports")]
        : sports.map((s) => sportLabel(s, locale));
}

export function LanguageChips({ ready }: { ready: Card["ready"] }) {
  const { t } = useI18n();
  return (
    <ul aria-label={t("ops.templates.languages")} className="flex flex-wrap gap-1">
      {WORD_LOCALES.map((l) => {
        const pct = ready[l];
        const name = t(`ops.words.lang.${l}`);
        return (
          <li key={l}>
            <Tag tone={pct >= 100 ? "plain" : pct > 0 ? "warning" : "danger"}>
              {pct >= 100 ? (
                <Check aria-hidden />
              ) : pct > 0 ? (
                <TriangleExclamation aria-hidden />
              ) : (
                <Xmark aria-hidden />
              )}
              {pct >= 100 ? name : `${name} ${pct}%`}
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

/** The first number in a line in the foreground weight ("Used by **3** academies"); no number, no change. */
function BoldNumber({ text }: { text: string }) {
  const m = /[\d\u0660-\u0669]+/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {text.slice(0, m.index)}
      <b className="font-semibold tabular-nums text-foreground">{m[0]}</b>
      {text.slice(m.index + m[0].length)}
    </>
  );
}

export function TemplateCardView({ card, actions }: { card: Card; actions: CardActions }) {
  const { t, format, locale } = useI18n();
  const suits = useSuits()(card.sports);
  const line = sectionsLine(card.sections.map((k) => t.dynamic(`console.website.kind.${k}`, k)));
  const retired = card.status === "retired";
  const stamp = shortDay(format, card.at);
  return (
    <article
      aria-label={card.name}
      className="flex h-full flex-col overflow-hidden rounded-surface border border-separator bg-surface"
    >
      <TemplateMini
        colour={card.colour}
        label={t("ops.templates.miniLabel", { name: card.name })}
        retired={retired}
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-base font-semibold" dir="auto">
            {card.name}
          </h2>
          <StatusChip status={card.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted">{t("ops.templates.suits")}</span>
          {suits.map((s) => (
            <Tag key={s}>{s}</Tag>
          ))}
        </div>
        <div className="text-sm">
          <p className="font-semibold">
            {t("ops.templates.sectionCount", { count: card.sections.length })}
          </p>
          <p className="text-muted" dir="auto">
            {line.more > 0
              ? t("ops.templates.sectionsMore", {
                  names: listJoin(line.names, locale),
                  count: line.more,
                })
              : listJoin(line.names, locale)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted">{t("ops.templates.languages")}</span>
          <LanguageChips ready={card.ready} />
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-separator pt-3">
          <div className="min-w-0 text-xs">
            <p>
              {card.status === "live"
                ? t("ops.templates.publishedOn", { version: card.version ?? 0, at: stamp })
                : card.status === "draft"
                  ? t("ops.templates.draftEdited", { version: card.draft ?? "", at: stamp })
                  : t("ops.templates.retiredOn", { version: card.version ?? 0, at: stamp })}
            </p>
            <p className="text-xs text-muted">
              <BoldNumber text={t("ops.templates.usedBy", { count: card.usedBy })} />
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {retired ? (
              <>
                <Button size="sm" variant="outline" onPress={() => actions.onVersions(card)}>
                  {t("ops.templates.versions")}
                </Button>
                <Button size="sm" variant="secondary" onPress={() => actions.onBringBack(card)}>
                  {t("ops.templates.bringBack")}
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="outline" onPress={() => actions.onEdit(card)}>
                  {t("ops.templates.edit")}
                </Button>
                {card.status === "draft" ? (
                  <Button size="sm" variant="primary" onPress={() => actions.onPublish(card)}>
                    {t("ops.templates.publish")}
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onPress={() => actions.onNewVersion(card)}>
                    {t("ops.templates.newVersion")}
                  </Button>
                )}
              </>
            )}
            <Dropdown>
              <Button
                isIconOnly
                aria-label={t("ops.templates.moreFor", { name: card.name })}
                className="size-7 min-h-0 min-w-0"
                size="sm"
                variant="ghost"
              >
                <Ellipsis aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu aria-label={t("ops.templates.moreFor", { name: card.name })}>
                  <Dropdown.Item
                    id="versions"
                    textValue={t("ops.templates.versions")}
                    onAction={() => actions.onVersions(card)}
                  >
                    <Label>{t("ops.templates.versions")}</Label>
                  </Dropdown.Item>
                  <Dropdown.Item
                    id="copy"
                    textValue={t("ops.templates.copy")}
                    onAction={() => actions.onCopy(card)}
                  >
                    <Copy aria-hidden className="size-4" />
                    <Label>{t("ops.templates.copy")}</Label>
                  </Dropdown.Item>
                  <Dropdown.Item
                    id="export"
                    textValue={t("ops.templates.export")}
                    onAction={() => actions.onExport(card)}
                  >
                    <ArrowDownToLine aria-hidden className="size-4" />
                    <Label>{t("ops.templates.export")}</Label>
                  </Dropdown.Item>
                  {retired ? null : (
                    <Dropdown.Item
                      id="retire"
                      textValue={t("ops.templates.retire")}
                      variant="danger"
                      onAction={() => actions.onRetire(card)}
                    >
                      <Archive aria-hidden className="size-4" />
                      <Label>{t("ops.templates.retire")}</Label>
                    </Dropdown.Item>
                  )}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
        </div>
      </div>
    </article>
  );
}
