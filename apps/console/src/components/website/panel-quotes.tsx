import type { SiteQuoteAskView } from "@academorix/api";
import { useApi, useAskSiteQuote, useSiteQuoteAsks } from "@academorix/api/react";
import {
  SITE_V2_LIMITS,
  type SiteQuoteItem,
  type SiteQuotesSection,
  type SiteText,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleXmark,
  Clock,
  EyeSlash,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Description, Input, Label, Modal, TextArea, TextField } from "@heroui/react";
import { useRef, useState } from "react";

import { formatDate, formatTime } from "@/components/dashboard/format";
import { EntityCombobox } from "@/components/dashboard/pickers";
import { Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { ItemList, LangText, type LangProps } from "./fields";

/*
 * Guardian quotes (kind `quotes`; canvas QuotePermission "Choosing quotes in the editor" and
 * "After a guardian takes it back"): only quotes with a recorded yes can be shown, named the way
 * the guardian chose. The academy asks ("Ask a guardian": the guardian, their own words from
 * feedback they gave, where the words came from); the guardian answers in the app, choosing how
 * to be named, and may take it back at any time. A yes is the quote's permission record (who and
 * when, copied onto the quote, never public); "Add to the section" puts an answered quote in with
 * the guardian's naming. A yes taken back takes the quote off the website at once (the server
 * drops it when the live site is read) and a section with no quote left is hidden, so visitors
 * never see an empty one. Asks and answers come from marketing; nothing is decided here.
 */

/** The ask behind a quote: its permission record, else the same words (the newest ask). */
function askOf(
  q: SiteQuoteItem,
  asks: readonly SiteQuoteAskView[],
  defaultLocale: string,
): SiteQuoteAskView | null {
  const p = q.permission;
  if (p) {
    const same = asks.find(
      (a) => a.permission?.recordedBy === p.recordedBy && a.permission.recordedAt === p.recordedAt,
    );
    if (same) return same;
  }
  const words = (q.quote[defaultLocale as keyof SiteText] ?? "").trim();
  return words ? (asks.find((a) => a.quote.trim() === words) ?? null) : null;
}

/** What visitors may see of one quote now. */
type QuoteState = "recorded" | "withdrawn" | "said_no" | "waiting" | "needed";

function stateOf(q: SiteQuoteItem, ask: SiteQuoteAskView | null): QuoteState {
  if (ask?.status === "withdrawn") return "withdrawn";
  if (ask?.status === "no") return "said_no";
  if (q.permission) return "recorded";
  if (ask?.status === "asked") return "waiting";
  return "needed";
}

export function QuotesFields({
  section: s,
  onChange,
  ...lp
}: LangProps & { section: SiteQuotesSection; onChange: (next: SiteQuotesSection) => void }) {
  const t = useT();
  const asks = useSiteQuoteAsks();
  const list = asks.data?.asks ?? [];
  const [asking, setAsking] = useState(false);

  const rows = s.items.map((q) => {
    const ask = askOf(q, list, lp.defaultLocale);
    return { q, ask, state: stateOf(q, ask) };
  });
  const used = new Set(rows.map((r) => r.ask?.id).filter(Boolean));
  // Answers not yet in the section: a yes to add, a question still waiting.
  const yesToAdd = list.filter((a) => a.status === "yes" && a.permission && !used.has(a.id));
  const waiting = list.filter((a) => a.status === "asked" && !used.has(a.id));
  const withdrawn = rows.filter((r) => r.state === "withdrawn");
  const shownLeft = rows.some((r) => r.state === "recorded");

  const add = (a: SiteQuoteAskView) =>
    onChange({
      ...s,
      items: [
        ...s.items,
        {
          quote: { [lp.defaultLocale]: a.quote },
          role: (a.attribution ?? {}) as SiteText,
          permission: a.permission,
        },
      ].slice(0, SITE_V2_LIMITS.quoteItems),
    });

  const chip = (state: QuoteState) =>
    state === "recorded" ? (
      <StatusChip icon={CircleCheck} label={t("console.website.quotes.recorded")} tone="success" />
    ) : state === "withdrawn" ? (
      <StatusChip
        icon={CircleXmark}
        label={t("console.website.quotes.withdrawnChip")}
        tone="default"
      />
    ) : state === "said_no" ? (
      <StatusChip icon={CircleXmark} label={t("console.website.quotes.saidNo")} tone="default" />
    ) : state === "waiting" ? (
      <StatusChip icon={Clock} label={t("console.website.quotes.waiting")} tone="warning" />
    ) : (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.website.quotes.needed")}
        tone="warning"
      />
    );

  const line = (q: SiteQuoteItem, ask: SiteQuoteAskView | null, state: QuoteState) => {
    const as = q.role[lp.lang] || q.role[lp.defaultLocale] || "";
    if (state === "recorded" && q.permission)
      return t("console.website.quotes.asLine", {
        name: as,
        date: formatDate(q.permission.recordedAt),
      });
    if (state === "waiting" && ask)
      return t("console.website.quotes.askedOn", { date: formatDate(ask.askedAt) });
    if (state === "withdrawn" && ask?.withdrawnAt)
      return t("console.website.quotes.takenOffAt", { time: formatTime(ask.withdrawnAt) });
    if (state === "needed") return t("console.website.quotes.neededHelp");
    return as;
  };

  return (
    <div className="grid gap-4">
      <p className="type-caption text-muted">{t("console.website.quotes.explain")}</p>

      {withdrawn.length > 0 ? (
        <Notice kind="warning">
          {t("console.website.quotes.withdrawnNotice", {
            time: withdrawn[0]!.ask?.withdrawnAt ? formatTime(withdrawn[0]!.ask.withdrawnAt) : "",
          })}
        </Notice>
      ) : null}

      <ItemList<SiteQuoteItem>
        items={s.items}
        max={SITE_V2_LIMITS.quoteItems}
        // Numbered, never the quote's own first words: the quote is shown in full just below.
        name={(_q, i) => t("console.website.quotes.numbered", { n: i + 1 })}
        onChange={(items) => onChange({ ...s, items })}
      >
        {(q, set) => {
          const row = rows.find((r) => r.q === q);
          const state = row?.state ?? "needed";
          return (
            <>
              <blockquote className="type-small border-s-2 border-separator ps-3">
                {q.quote[lp.defaultLocale] ?? ""}
              </blockquote>
              <div className="flex flex-wrap items-center gap-2">
                {chip(state)}
                <span className="type-caption text-muted">{line(q, row?.ask ?? null, state)}</span>
              </div>
              {lp.lang !== lp.defaultLocale ? (
                // The guardian's own words stay as they gave them; a translation is the academy's.
                <LangText
                  {...lp}
                  multiline
                  help={t("console.website.quotes.translateHelp")}
                  label={t("console.website.quotes.quote")}
                  maxLength={SITE_V2_LIMITS.quote}
                  value={q.quote}
                  onChange={(quote) => set({ ...q, quote })}
                />
              ) : null}
            </>
          );
        }}
      </ItemList>

      {s.items.length > 0 && !shownLeft ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip
            icon={EyeSlash}
            label={t("console.website.quotes.sectionHidden")}
            tone="default"
          />
          <span className="type-caption text-muted">
            {t("console.website.quotes.sectionHiddenHelp")}
          </span>
        </div>
      ) : null}

      {yesToAdd.length > 0 || waiting.length > 0 ? (
        <ul className="grid gap-2">
          {yesToAdd.map((a) => (
            <li
              key={a.id}
              className="grid gap-2 rounded-(--r-surface) border border-separator bg-surface p-3"
            >
              <span className="type-small">“{a.quote}”</span>
              <span className="flex flex-wrap items-center gap-2">
                <StatusChip
                  icon={CircleCheck}
                  label={t("console.website.quotes.recorded")}
                  tone="success"
                />
                <span className="type-caption flex-1 text-muted">
                  {t("console.website.quotes.asLine", {
                    name: (a.attribution as SiteText | null)?.[lp.lang] ?? a.attribution?.en ?? "",
                    date: a.permission ? formatDate(a.permission.recordedAt) : "",
                  })}
                </span>
                <Button
                  isDisabled={s.items.length >= SITE_V2_LIMITS.quoteItems}
                  size="sm"
                  variant="secondary"
                  onPress={() => add(a)}
                >
                  <Plus aria-hidden className="size-4" />
                  {t("console.website.quotes.addToSection")}
                </Button>
              </span>
            </li>
          ))}
          {waiting.map((a) => (
            <li
              key={a.id}
              className="grid gap-2 rounded-(--r-surface) border border-separator bg-surface p-3"
            >
              <span className="type-small">“{a.quote}”</span>
              <span className="flex flex-wrap items-center gap-2">
                <StatusChip
                  icon={Clock}
                  label={t("console.website.quotes.waiting")}
                  tone="warning"
                />
                <span className="type-caption text-muted">
                  {t("console.website.quotes.askedOn", { date: formatDate(a.askedAt) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <Button
        className="justify-self-start"
        size="sm"
        variant="secondary"
        onPress={() => setAsking(true)}
      >
        {t("console.website.quotes.askGuardian")}
      </Button>
      <AskGuardianDialog isOpen={asking} onOpenChange={setAsking} />
    </div>
  );
}

/** "Ask a guardian": who, their own words, and where the words came from. */
function AskGuardianDialog({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="md">
        {isOpen ? <AskGuardianBody onDone={() => onOpenChange(false)} /> : null}
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function AskGuardianBody({ onDone }: { onDone: () => void }) {
  const t = useT();
  const api = useApi();
  const ask = useAskSiteQuote();
  const [guardian, setGuardian] = useState<string | null>(null);
  const [quote, setQuote] = useState("");
  const [source, setSource] = useState("");
  // Guardians found by name (the Families search: only households this person may see); one
  // of their children names the team in a role-only naming, never the child.
  const childOf = useRef(new Map<string, string | undefined>());
  const load = async (q: string) => {
    const page = await api.adminHouseholds(q.trim() ? { q: q.trim() } : undefined);
    return page.items.flatMap((h) =>
      h.guardians.map((g) => {
        childOf.current.set(g.userId, h.children[0]?.athleteId);
        return { id: g.userId, label: g.name, description: h.name };
      }),
    );
  };
  const ready = !!guardian && quote.trim().length > 0 && quote.length <= SITE_V2_LIMITS.quote;

  return (
    <Modal.Dialog aria-label={t("console.website.quotes.askTitle")} data-editor-modal="">
      <Modal.Header>
        <Modal.Heading className="type-body-lg font-semibold!">
          {t("console.website.quotes.askTitle")}
        </Modal.Heading>
      </Modal.Header>
      <Modal.Body className="grid gap-4">
        <p className="type-small text-muted">{t("console.website.quotes.askBody")}</p>
        <EntityCombobox
          isRequired
          label={t("console.website.quotes.guardian")}
          load={load}
          value={guardian}
          onChange={setGuardian}
        />
        <TextField isRequired maxLength={SITE_V2_LIMITS.quote} value={quote} onChange={setQuote}>
          <div className="flex items-baseline justify-between gap-2">
            <Label>{t("console.website.quotes.theirWords")}</Label>
            <span aria-hidden className="type-caption text-muted tabular-nums">
              {quote.length} / {SITE_V2_LIMITS.quote}
            </span>
          </div>
          <TextArea className="resize-none" rows={4} />
          <Description>{t("console.website.quotes.theirWordsHelp")}</Description>
        </TextField>
        <TextField maxLength={120} value={source} onChange={setSource}>
          <Label>{t("console.website.quotes.source")}</Label>
          <Input placeholder={t("console.website.quotes.sourcePlaceholder")} />
        </TextField>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onDone}>
          {t("console.drawer.cancel")}
        </Button>
        <Button
          isDisabled={!ready}
          isPending={ask.isPending}
          variant="primary"
          onPress={() =>
            guardian &&
            ask.mutate(
              {
                guardianId: guardian,
                quote: quote.trim(),
                source: source.trim() || undefined,
                athleteId: childOf.current.get(guardian),
              },
              {
                onSuccess: () => {
                  notify.success(t("console.website.quotes.askSent"));
                  onDone();
                },
                onError: (e) => notify.apiError(e),
              },
            )
          }
        >
          {t("console.website.quotes.askSend")}
        </Button>
      </Modal.Footer>
    </Modal.Dialog>
  );
}
