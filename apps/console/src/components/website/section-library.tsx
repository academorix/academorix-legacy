import type { PictogramName } from "@academorix/brand/pictograms";
import type { SiteSectionKindV2 } from "@academorix/domain";
import { Database, Xmark } from "@gravity-ui/icons";
import { Button, Chip, Modal, SearchField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { Pictogram } from "@/components/dashboard/pictogram";
import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * The section library (canvas EditorLibrary; ui.md §5d "Section library"): "+ Add section" opens
 * a dialog of cards in the board's groups (Start here, About you, From your academy, Get in touch,
 * Media), each a brand pictogram, the name, "Live data" where the records fill it, and one line of
 * what it shows. A search narrows the cards. Choosing one adds it after the selected section (or
 * at the end of the page) and selects it; the announcement bar card opens the bar's settings
 * (every page has one bar), and the booking form's card opens the form's settings (the form is
 * the built-in /trial page). A page at its limit says so and every section card is off. Cards for
 * sections that have no section kind yet show "Coming" and can't be chosen.
 */

/** The brand pictogram each kind wears (decorative; the name says what it is). */
export const KIND_PICTOGRAM: Partial<Record<SiteSectionKindV2, PictogramName>> = {
  hero: "programme-elite",
  text: "report",
  features: "class",
  numbers: "attendance",
  faq: "message",
  cta: "next",
  contact: "venue",
  events: "session",
  programmes: "programme-team",
  schedule: "schedule",
  trials: "athlete",
  fees: "payment",
  branches: "venue",
  gallery: "report",
  quotes: "guardian",
  coaches: "coach",
  results: "exam",
  news: "report",
};

/** A card that is not a section kind yet (shown as "Coming"). */
type ComingId = "openDay" | "partners" | "register" | "enquiry" | "appDownload";

/**
 * A card that opens settings instead of adding a section: the booking form is the built-in
 * `/trial` page (generated, decision G), so its card opens the form's settings.
 */
export type LibraryAction = "trialForm";

type Card =
  | { type: "kind"; kind: SiteSectionKindV2; live?: boolean }
  | { type: "announcement" }
  | { type: "action"; id: LibraryAction; pictogram: PictogramName }
  | { type: "coming"; id: ComingId; pictogram: PictogramName; live?: boolean };

type GroupId = "start" | "about" | "live" | "touch" | "media";

/** The board's groups, in its order. */
const GROUPS: readonly { id: GroupId; cards: readonly Card[] }[] = [
  {
    id: "start",
    cards: [
      { type: "kind", kind: "hero" },
      { type: "kind", kind: "cta" },
      { type: "announcement" },
      { type: "coming", id: "openDay", pictogram: "session" },
    ],
  },
  {
    id: "about",
    cards: [
      { type: "kind", kind: "text" },
      { type: "kind", kind: "features" },
      { type: "kind", kind: "numbers" },
      { type: "kind", kind: "coaches" },
      { type: "kind", kind: "quotes" },
      { type: "coming", id: "partners", pictogram: "symbol" },
    ],
  },
  {
    id: "live",
    cards: [
      { type: "kind", kind: "programmes", live: true },
      { type: "kind", kind: "schedule", live: true },
      { type: "kind", kind: "trials", live: true },
      { type: "kind", kind: "fees", live: true },
      { type: "kind", kind: "branches", live: true },
      { type: "kind", kind: "events", live: true },
      { type: "kind", kind: "results", live: true },
    ],
  },
  {
    id: "touch",
    cards: [
      { type: "action", id: "trialForm", pictogram: "athlete" },
      { type: "coming", id: "register", pictogram: "guardian" },
      { type: "coming", id: "enquiry", pictogram: "message" },
      { type: "kind", kind: "contact" },
      { type: "kind", kind: "faq" },
      { type: "coming", id: "appDownload", pictogram: "next" },
    ],
  },
  {
    id: "media",
    cards: [
      { type: "kind", kind: "gallery" },
      { type: "kind", kind: "news" },
    ],
  },
];

export function SectionLibrary({
  isOpen,
  onOpenChange,
  onChoose,
  onChooseAnnouncement,
  onChooseAction,
  isFull,
  pageName,
  afterName,
  count,
  max,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (kind: SiteSectionKindV2) => void;
  /** The announcement bar card: open the bar's settings. */
  onChooseAnnouncement: () => void;
  /** A card that opens settings (the booking form). */
  onChooseAction: (id: LibraryAction) => void;
  /** The page has the most sections it may have. */
  isFull: boolean;
  /** The page the section goes on. */
  pageName: string;
  /** The section it goes after (null: the end of the page). */
  afterName: string | null;
  count: number;
  max: number;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase();
  const words = (c: Card) => {
    if (c.type === "kind")
      return {
        name: t.dynamic(`console.website.kind.${c.kind}`, c.kind),
        help: t.dynamic(`console.website.kindHelp.${c.kind}`, ""),
      };
    if (c.type === "announcement")
      return {
        name: t("console.website.frame.announcement"),
        help: t("console.website.library.announcementHelp"),
      };
    // An action card keeps the words it had as a "coming" card (the board's name and line).
    return {
      name: t.dynamic(`console.website.library.coming.${c.id}`, c.id),
      help: t.dynamic(`console.website.library.comingHelp.${c.id}`, ""),
    };
  };
  const close = () => {
    onOpenChange(false);
    setQuery("");
  };
  const where = isFull
    ? t("console.website.library.whereFull", { page: pageName, count, max })
    : afterName
      ? t("console.website.library.whereAfter", { page: pageName, name: afterName })
      : t("console.website.library.whereEnd", { page: pageName });
  const groups = GROUPS.map((g) => ({
    ...g,
    cards: g.cards.filter((c) => {
      if (!q) return true;
      const w = words(c);
      return `${w.name} ${w.help}`.toLocaleLowerCase().includes(q);
    }),
  })).filter((g) => g.cards.length > 0);

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => (open ? onOpenChange(true) : close())}>
      <Modal.Container size="lg">
        <Modal.Dialog
          aria-label={t("console.website.library.title")}
          className="max-w-[min(1320px,calc(100vw-3rem))] gap-0 p-0"
        >
          <Modal.Header className="flex flex-row items-center gap-3 border-b border-separator px-5 py-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="type-body-lg font-semibold">{t("console.website.library.title")}</h2>
              <span className="type-caption text-muted">{where}</span>
            </span>
            <SearchField
              aria-label={t("console.website.library.find")}
              className="w-60 max-w-[40%]"
              value={query}
              variant="secondary"
              onChange={setQuery}
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("console.website.library.find")} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <Button
              isIconOnly
              aria-label={t("console.website.library.close")}
              className="size-7 min-w-7"
              size="sm"
              variant="ghost"
              onPress={close}
            >
              <Xmark aria-hidden className="size-4" />
            </Button>
          </Modal.Header>
          <Modal.Body className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto p-5">
            {isFull ? <Notice kind="warning">{t("console.website.library.full")}</Notice> : null}
            {groups.length === 0 ? (
              <p className="type-small text-muted">{t("console.website.library.none")}</p>
            ) : null}
            {groups.map((g) => (
              <section
                key={g.id}
                aria-labelledby={`library-${g.id}`}
                className="flex flex-col gap-2"
              >
                <h3
                  className="type-caption font-semibold tracking-wide text-muted uppercase"
                  id={`library-${g.id}`}
                >
                  {t.dynamic(`console.website.library.group.${g.id}`, g.id)}
                </h3>
                {g.id === "live" ? (
                  <p className="type-caption text-muted">{t("console.website.library.liveHelp")}</p>
                ) : null}
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {g.cards.map((c) => {
                    const w = words(c);
                    const key =
                      c.type === "kind"
                        ? c.kind
                        : c.type === "coming" || c.type === "action"
                          ? c.id
                          : "announcement";
                    const pictogram =
                      c.type === "kind"
                        ? (KIND_PICTOGRAM[c.kind] ?? "report")
                        : c.type === "coming" || c.type === "action"
                          ? c.pictogram
                          : "message";
                    const off = c.type === "coming" || (c.type === "kind" && isFull);
                    return (
                      <li key={key} className="flex">
                        <LibraryCard
                          coming={c.type === "coming"}
                          help={w.help}
                          isDisabled={off}
                          live={!!("live" in c && c.live)}
                          name={w.name}
                          pictogram={pictogram}
                          onPress={() => {
                            if (c.type === "kind") onChoose(c.kind);
                            else if (c.type === "announcement") onChooseAnnouncement();
                            else if (c.type === "action") onChooseAction(c.id);
                            close();
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** One card: a pressable button with every state (hover, pressed, focus, disabled). */
function LibraryCard({
  name,
  help,
  pictogram,
  live,
  coming,
  isDisabled,
  onPress,
}: {
  name: string;
  help: string;
  pictogram: PictogramName;
  live: boolean;
  coming: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  return (
    <button
      aria-disabled={isDisabled || undefined}
      className={clsx(
        "flex w-full min-w-0 items-start gap-2.5 rounded-surface border border-field-border bg-field-background px-3 py-2.5 text-start text-foreground outline-none transition-[background-color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        isDisabled
          ? "cursor-not-allowed opacity-50"
          : "hover:bg-surface-secondary active:scale-[0.97] motion-reduce:active:scale-100",
      )}
      disabled={isDisabled}
      type="button"
      onClick={onPress}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-surface bg-surface-tertiary text-accent">
        <Pictogram name={pictogram} size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="type-small font-semibold">{name}</span>
          {live ? (
            <StatusChip icon={Database} label={t("console.website.liveData")} tone="accent" />
          ) : null}
          {coming ? (
            <Chip size="sm" variant="secondary">
              <Chip.Label>{t("console.website.library.comingChip")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
        {help ? <span className="type-caption text-muted">{help}</span> : null}
      </span>
    </button>
  );
}
