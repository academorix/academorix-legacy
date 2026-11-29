import type { PictogramName } from "@academorix/brand/pictograms";
import { SITE_EMBED_KINDS, type SiteFormKind, type SiteSectionKindV2 } from "@academorix/domain";
import { Xmark } from "@gravity-ui/icons";
import { Button, Modal, SearchField } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { EMBED_PICTOGRAM, EmbedLibraryGroup } from "./editor-extras-embed";
import { LibraryCard } from "./library-card";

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
export const KIND_PICTOGRAM: Record<SiteSectionKindV2, PictogramName> = {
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
  openday: "session",
  partners: "symbol",
  form: "athlete",
  app: "next",
  ...EMBED_PICTOGRAM,
};

/** The pictogram of a form section's card, per form. */
const FORM_PICTOGRAM: Record<SiteFormKind, PictogramName> = {
  trial: "athlete",
  register: "guardian",
  enquiry: "message",
};

/** The card words of a form section, per form (the board's "Book a trial", "Register" …). */
const FORM_WORDS: Record<SiteFormKind, string> = {
  trial: "trialForm",
  register: "register",
  enquiry: "enquiry",
};

type Card =
  | { type: "kind"; kind: SiteSectionKindV2; live?: boolean }
  | { type: "form"; variant: SiteFormKind }
  | { type: "announcement" };

type GroupId = "start" | "about" | "live" | "touch" | "media";

/** The board's groups, in its order. */
const GROUPS: readonly { id: GroupId; cards: readonly Card[] }[] = [
  {
    id: "start",
    cards: [
      { type: "kind", kind: "hero" },
      { type: "kind", kind: "cta" },
      { type: "announcement" },
      { type: "kind", kind: "openday" },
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
      { type: "kind", kind: "partners" },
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
      { type: "form", variant: "trial" },
      { type: "form", variant: "register" },
      { type: "form", variant: "enquiry" },
      { type: "kind", kind: "contact" },
      { type: "kind", kind: "faq" },
      { type: "kind", kind: "app" },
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
  isFull,
  pageName,
  afterName,
  count,
  max,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Add a section (a form section with its form). */
  onChoose: (kind: SiteSectionKindV2, variant?: SiteFormKind) => void;
  /** The announcement bar card: open the bar's settings. */
  onChooseAnnouncement: () => void;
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
    return {
      name: t.dynamic(`console.website.library.coming.${FORM_WORDS[c.variant]}`, c.variant),
      help: t.dynamic(`console.website.library.comingHelp.${FORM_WORDS[c.variant]}`, ""),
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
  const embedKinds = SITE_EMBED_KINDS.filter(
    (k) =>
      !q ||
      `${t.dynamic(`console.website.embed.${k}`, k)} ${t.dynamic(`console.website.embed.${k}Help`, "")}`
        .toLocaleLowerCase()
        .includes(q),
  );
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
          data-editor-modal=""
        >
          <Modal.Header className="flex flex-row items-center gap-3 border-b border-separator px-5 py-3">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="type-body-lg font-semibold!">{t("console.website.library.title")}</h2>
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
            {groups.length === 0 && embedKinds.length === 0 ? (
              <p className="type-small text-muted">{t("console.website.library.none")}</p>
            ) : null}
            {groups.map((g) => (
              <section
                key={g.id}
                aria-labelledby={`library-${g.id}`}
                className="flex flex-col gap-2"
              >
                <h3
                  className="type-caption font-semibold! tracking-wide text-muted uppercase"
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
                        : c.type === "form"
                          ? `form-${c.variant}`
                          : "announcement";
                    const pictogram =
                      c.type === "kind"
                        ? KIND_PICTOGRAM[c.kind]
                        : c.type === "form"
                          ? FORM_PICTOGRAM[c.variant]
                          : "message";
                    const off = c.type !== "announcement" && isFull;
                    return (
                      <li key={key} className="flex">
                        <LibraryCard
                          help={w.help}
                          isDisabled={off}
                          live={!!("live" in c && c.live)}
                          name={w.name}
                          iconKey={key}
                          pictogram={pictogram}
                          onPress={() => {
                            if (c.type === "kind") onChoose(c.kind);
                            else if (c.type === "form") onChoose("form", c.variant);
                            else onChooseAnnouncement();
                            close();
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {embedKinds.length > 0 ? (
              <EmbedLibraryGroup
                isFull={isFull}
                kinds={embedKinds}
                onChoose={(kind) => {
                  onChoose(kind);
                  close();
                }}
              />
            ) : null}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
