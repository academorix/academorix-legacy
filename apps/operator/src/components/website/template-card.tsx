import {
  Archive,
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
import type { CSSProperties } from "react";

import { useI18n } from "@/lib/i18n";
import { sportLabel } from "@/lib/sport-label";
import { shortDay } from "@/lib/website-dates";
import { sectionsLine, type TemplateCard as Card } from "@/lib/templates-view";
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
}

/** A drawn miniature of the starting page, tinted by the template's own colour (retired: grey). */
export function TemplateMini({ accent, retired }: { accent: string | null; retired: boolean }) {
  const tint = { "--tpl": accent ?? "var(--accent)" } as CSSProperties;
  return (
    <div
      aria-hidden
      className={`light space-y-2 bg-background p-3 ${retired ? "opacity-60 grayscale" : ""}`}
      style={tint}
    >
      <div className="flex items-center gap-1.5">
        <span className="size-3 rounded-control bg-foreground" />
        <span className="h-1.5 w-8 rounded-full bg-muted/40" />
        <span className="h-1.5 w-8 rounded-full bg-muted/40" />
        <span className="h-1.5 w-8 rounded-full bg-muted/40" />
        <span className="ms-auto h-3 w-10 rounded-full bg-(--tpl)" />
      </div>
      <div className="grid grid-cols-[1.2fr_1fr] gap-3">
        <div className="space-y-2 pt-2">
          <span className="block h-2.5 w-full rounded-full bg-foreground" />
          <span className="block h-1.5 w-4/5 rounded-full bg-muted/50" />
          <span className="block h-4 w-14 rounded-full bg-(--tpl)" />
        </div>
        <span className="block h-20 rounded-control bg-(--tpl)" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="block h-5 rounded-control border-b-2 border-(--tpl) bg-surface"
          />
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
            <Chip
              color={pct >= 100 ? "default" : pct > 0 ? "warning" : "danger"}
              size="sm"
              variant="secondary"
            >
              {pct >= 100 ? (
                <Check aria-hidden className="size-3" />
              ) : pct > 0 ? (
                <TriangleExclamation aria-hidden className="size-3" />
              ) : (
                <Xmark aria-hidden className="size-3" />
              )}
              <Chip.Label>{pct >= 100 ? name : `${name} ${pct}%`}</Chip.Label>
            </Chip>
          </li>
        );
      })}
    </ul>
  );
}

export function TemplateCardView({ card, actions }: { card: Card; actions: CardActions }) {
  const { t, format } = useI18n();
  const suits = useSuits()(card.sports);
  const line = sectionsLine(card.sections.map((k) => t.dynamic(`console.website.kind.${k}`, k)));
  const retired = card.status === "retired";
  const stamp = shortDay(format, card.at);
  return (
    <article
      aria-label={card.name}
      className="flex h-full flex-col overflow-hidden rounded-surface border border-separator bg-surface"
    >
      <TemplateMini accent={card.accent} retired={retired} />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-base font-semibold" dir="auto">
            {card.name}
          </h2>
          <StatusChip status={card.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t("ops.templates.suits")}</span>
          {suits.map((s) => (
            <Chip key={s} size="sm" variant="secondary">
              <Chip.Label>{s}</Chip.Label>
            </Chip>
          ))}
        </div>
        <div className="text-sm">
          <p className="font-semibold">
            {t("ops.templates.sectionCount", { count: card.sections.length })}
          </p>
          <p className="text-muted" dir="auto">
            {line.more > 0
              ? t("ops.templates.sectionsMore", {
                  names: line.names.join(", "),
                  count: line.more,
                })
              : line.names.join(", ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t("ops.templates.languages")}</span>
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
            <p className="text-muted">{t("ops.templates.usedBy", { count: card.usedBy })}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {retired ? (
              <>
                <Button size="sm" variant="secondary" onPress={() => actions.onVersions(card)}>
                  {t("ops.templates.versions")}
                </Button>
                <Button size="sm" variant="secondary" onPress={() => actions.onBringBack(card)}>
                  {t("ops.templates.bringBack")}
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="secondary" onPress={() => actions.onEdit(card)}>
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
