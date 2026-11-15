import {
  SITE_V2_LIMITS,
  announcementState,
  type SiteAnnouncement,
  type SiteChoice,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteText,
} from "@academorix/domain";
import { CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { ViewSegment } from "@/components/dashboard/layout";
import { formatShortDate } from "@/components/dashboard/format";
import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { DUBAI_OFFSET, DubaiDateTimeField, daysUntil, dubaiLabel, dubaiShort } from "./dubai-time";
import { LangText, dirOf, type LangProps } from "./fields";
import { withText } from "./website-model";

/*
 * The announcement bar's settings (canvas EditorAnnouncementBar): the message (one line, the
 * limit the server enforces), an optional link to an offer of the fees section, a page of the
 * site or an address, and when the bar shows, in Dubai time (UTC+4). The bar hides itself after
 * its end (or when its offer ends), the message stays here; the status block says where it
 * stands: scheduled, live or ended. Nothing is saved from here except the document's own
 * `announcement`; the editor's autosave and Publish do the rest.
 */

type Mode = "offer" | "page" | "address";

/** One offer the fees sections of the site chose, with the words the academy typed for it. */
export interface AnnouncementOffer {
  ref: string;
  label: string;
  /** The page of the fees section that shows it (where the link goes). */
  path: string;
  /** From the offers' own records: ended offers can't be linked. */
  state?: "live" | "upcoming" | "ended";
  endsOn?: string | null;
}

/** The offers the site's fees sections show, once each, in the order of the pages. */
export function announcementOffers(
  doc: SiteDocumentV2,
  lang: SiteLocale,
  states?: ReadonlyMap<string, Pick<AnnouncementOffer, "state" | "endsOn">>,
): AnnouncementOffer[] {
  const seen = new Set<string>();
  const out: AnnouncementOffer[] = [];
  for (const page of doc.pages)
    for (const s of page.sections) {
      if (s.kind !== "fees") continue;
      for (const c of (s as { offers?: SiteChoice[] }).offers ?? []) {
        if (seen.has(c.ref)) continue;
        seen.add(c.ref);
        out.push({
          ref: c.ref,
          label: c.label[lang] || c.label[doc.defaultLocale] || c.ref,
          path: page.path,
          ...states?.get(c.ref),
        });
      }
    }
  return out;
}

/**
 * The document with the announcement's offer link dropped when no fees section shows that offer
 * any more (the server refuses a bar that points at an offer the site does not show). The bar's
 * link to the fees page stays; only the offer on it goes. Pure.
 */
export function withoutGoneOffer(doc: SiteDocumentV2): SiteDocumentV2 {
  const ref = doc.announcement?.offerRef;
  if (!ref) return doc;
  const shown = doc.pages.some((p) =>
    p.sections.some(
      (s) =>
        s.kind === "fees" &&
        ((s as { offers?: SiteChoice[] }).offers ?? []).some((c) => c.ref === ref),
    ),
  );
  return shown ? doc : { ...doc, announcement: { ...doc.announcement!, offerRef: null } };
}

export function AnnouncementForm({
  value,
  onChange,
  doc,
  offerStates,
  ...lp
}: LangProps & {
  value: SiteAnnouncement | null;
  onChange: (a: SiteAnnouncement | null) => void;
  doc: SiteDocumentV2;
  /** What the offers' own records say (ended, upcoming); from the offers list when it is there. */
  offerStates?: ReadonlyMap<string, Pick<AnnouncementOffer, "state" | "endsOn">>;
}) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const offers = useMemo(
    () => announcementOffers(doc, lp.lang, offerStates),
    [doc, lp.lang, offerStates],
  );
  const a: SiteAnnouncement = value ?? { text: {}, link: null };
  const message = a.text[lp.lang] ?? "";
  const max = SITE_V2_LIMITS.announcement;
  const over = [...message].length - max;
  const has = !!a.text[lp.defaultLocale]?.trim();

  // Which kind of link is being written; it starts from the link the bar has.
  const [mode, setMode] = useState<Mode>(
    a.offerRef
      ? "offer"
      : a.link?.href.startsWith("/")
        ? "page"
        : a.link?.href
          ? "address"
          : "offer",
  );
  const set = (patch: Partial<SiteAnnouncement>) => onChange({ ...a, ...patch });
  // The link is written here and only joins the bar once it is whole (an address and its words in
  // the default language): a half-written link would stop the draft from saving.
  const [pending, setPending] = useState<{
    words: SiteText;
    href: string;
    offerRef: string | null;
  }>(() => ({
    words: a.link?.label ?? {},
    href: a.link?.href ?? "",
    offerRef: a.offerRef ?? null,
  }));
  const commit = (p: typeof pending) => {
    setPending(p);
    const whole = p.href.trim() !== "" && !!p.words[lp.defaultLocale]?.trim();
    set(
      whole
        ? { link: { label: p.words, href: p.href.trim() }, offerRef: p.offerRef }
        : { link: null, offerRef: null },
    );
  };

  const state = announcementState(a, now);
  const startsAt = a.startsAt ?? null;
  const endsAt = a.endsAt ?? null;
  const endBeforeStart = !!startsAt && !!endsAt && Date.parse(endsAt) <= Date.parse(startsAt);
  const offer = a.offerRef ? offers.find((o) => o.ref === a.offerRef) : undefined;
  const offerEnded = mode === "offer" && offer?.state === "ended";
  const bad = over > 0 || endBeforeStart;
  const pages = doc.pages.filter((p) => !p.hidden);
  const hasText = Object.values(a.text).some((v) => v?.trim());

  const status =
    state === "scheduled" ? (
      <StatusRow
        chip={
          <StatusChip
            icon={Clock}
            label={t("console.website.announcement.scheduled")}
            tone="warning"
          />
        }
        detail={t("console.website.announcement.scheduledDetail", {
          to: endsAt ? dubaiShort(endsAt) : "—",
        })}
        title={t("console.website.announcement.scheduledTitle", { from: dubaiLabel(startsAt!) })}
      />
    ) : state === "ended" ? (
      <StatusRow
        chip={
          <StatusChip icon={Clock} label={t("console.website.announcement.ended")} tone="default" />
        }
        detail={t("console.website.announcement.endedDetail")}
        title={t("console.website.announcement.endedTitle", { at: dubaiShort(endsAt!) })}
      />
    ) : hasText ? (
      <StatusRow
        chip={
          <StatusChip
            icon={CircleCheck}
            label={t("console.website.announcement.live")}
            tone="success"
          />
        }
        detail={
          endsAt
            ? t("console.website.announcement.liveEnds", {
                days: daysUntil(endsAt, now),
                at: dubaiLabel(endsAt),
              })
            : t("console.website.announcement.liveNoEnd")
        }
        title={t("console.website.announcement.liveTitle")}
      />
    ) : null;

  return (
    <div className="grid gap-5">
      {!has ? <Notice kind="info">{t("console.website.announcement.empty")}</Notice> : status}

      <div className="grid gap-1.5">
        <TextField
          isInvalid={over > 0}
          value={message}
          onChange={(v) => set({ text: withText(a.text, lp.lang, v) })}
        >
          <div className="flex items-baseline justify-between gap-2">
            <Label className="type-small font-medium">
              {t("console.website.announcement.message")}
            </Label>
            <span
              aria-hidden
              className={clsx(
                "type-caption shrink-0 tabular-nums",
                over > 0 ? "text-danger" : "text-muted",
              )}
              dir="ltr"
            >
              {[...message].length} / {max}
            </span>
          </div>
          <Input
            dir={dirOf(lp.lang)}
            lang={lp.lang}
            placeholder={
              lp.lang === lp.defaultLocale
                ? t("console.website.announcement.messageExample")
                : a.text[lp.defaultLocale]
            }
          />
        </TextField>
        {over > 0 ? (
          <p className="type-caption flex items-center gap-1.5 text-danger" role="alert">
            <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
            {t("console.website.announcement.tooLong", { over })}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <span className="type-small font-medium">
          {t("console.website.announcement.link")}{" "}
          <span className="font-normal text-muted">
            {t("console.website.announcement.optional")}
          </span>
        </span>
        <ViewSegment<Mode>
          fullWidth
          ariaLabel={t("console.website.announcement.link")}
          options={[
            { id: "offer", label: t("console.website.announcement.linkOffer") },
            { id: "page", label: t("console.website.announcement.linkPage") },
            { id: "address", label: t("console.website.announcement.linkAddress") },
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m);
            commit({ ...pending, href: "", offerRef: null });
          }}
        />
        {mode === "offer" ? (
          <>
            <EnumCombobox
              clearable
              emptyLabel={t("console.website.announcement.noOffers")}
              label={t("console.website.announcement.offerLabel")}
              options={offers.map((o) => ({ id: o.ref, label: o.label }))}
              value={pending.offerRef}
              onChange={(ref) => {
                const o = offers.find((x) => x.ref === ref);
                commit({ ...pending, href: o?.path ?? "", offerRef: ref });
              }}
            />
            {offers.length === 0 ? (
              <p className="type-caption text-muted">
                {t("console.website.announcement.chooseOffersFirst")}
              </p>
            ) : null}
            {offerEnded ? (
              <p className="type-caption flex items-start gap-1.5 text-warning" role="status">
                <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {offer?.endsOn
                  ? t("console.website.announcement.offerEndedOn", {
                      date: formatShortDate(offer.endsOn),
                    })
                  : t("console.website.announcement.offerEnded")}
              </p>
            ) : null}
          </>
        ) : mode === "page" ? (
          <EnumCombobox
            clearable
            label={t("console.website.announcement.pageLabel")}
            options={pages.map((p) => ({
              id: p.path,
              label: p.title[lp.lang] || p.title[lp.defaultLocale] || p.path,
            }))}
            value={pending.href.startsWith("/") ? pending.href : null}
            onChange={(href) => commit({ ...pending, href: href ?? "", offerRef: null })}
          />
        ) : (
          <TextField
            value={pending.href.startsWith("/") ? "" : pending.href}
            onChange={(v) => commit({ ...pending, href: v.trim(), offerRef: null })}
          >
            <Label className="type-small font-medium">
              {t("console.website.announcement.addressLabel")}
            </Label>
            <Input dir="ltr" inputMode="url" placeholder="https://" />
          </TextField>
        )}
        <LangText
          {...lp}
          label={t("console.website.announcement.linkWords")}
          maxLength={SITE_V2_LIMITS.announcementLink}
          value={pending.words}
          onChange={(words) => commit({ ...pending, words })}
        />
        {pending.href && !pending.words[lp.defaultLocale]?.trim() ? (
          <p className="type-caption text-muted">{t("console.website.announcement.wordsNeeded")}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <DubaiDateTimeField
          label={t("console.website.announcement.from")}
          value={startsAt}
          onChange={(iso) => set({ startsAt: iso })}
        />
        <DubaiDateTimeField
          invalid={endBeforeStart}
          label={t("console.website.announcement.until")}
          value={endsAt}
          onChange={(iso) => set({ endsAt: iso })}
        />
      </div>
      {endBeforeStart ? (
        <p className="type-caption flex items-center gap-1.5 text-danger" role="alert">
          <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
          {t("console.website.announcement.endBeforeStart")}
        </p>
      ) : (
        <p className="type-caption -mt-3 text-muted">
          {t("console.website.announcement.dubai", { offset: DUBAI_OFFSET })}
        </p>
      )}

      {bad ? (
        <>
          <Notice kind="warning">{t("console.website.announcement.lastSavedStays")}</Notice>
          <p className="type-caption flex items-center gap-1.5 text-danger">
            <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
            {t("console.website.announcement.notSaved")}
          </p>
        </>
      ) : has ? (
        <p className="type-caption flex items-center gap-1.5 text-muted">
          <CircleCheck aria-hidden className="size-3.5 shrink-0" />
          {t("console.website.announcement.savedToDraft")}
        </p>
      ) : (
        <p className="type-caption flex items-center gap-1.5 text-muted">
          <CircleInfo aria-hidden className="size-3.5 shrink-0" />
          {t("console.website.announcement.nothingToSave")}
        </p>
      )}
    </div>
  );
}

function StatusRow({
  title,
  detail,
  chip,
}: {
  title: string;
  detail: string;
  chip: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-separator bg-surface-secondary p-3">
      <span className="grid min-w-0 gap-0.5">
        <b className="type-small">{title}</b>
        <span className="type-caption text-muted">{detail}</span>
      </span>
      {chip}
    </div>
  );
}
