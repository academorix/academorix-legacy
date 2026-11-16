import { useMe, useSiteOfferChoices } from "@academorix/api/react";
import type { SiteOfferChoiceView, SiteOfferChoicesView } from "@academorix/api";
import {
  SITE_V2_LIMITS,
  formatMoney,
  type SiteChoice,
  type SiteFeesSection,
  type SiteLocale,
} from "@academorix/domain";
import {
  Check,
  Clock,
  Lock,
  Magnifier,
  Plus,
  Tag,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, SearchField, Skeleton } from "@heroui/react";
import { arrayMove } from "@dnd-kit/sortable";
import { clsx } from "clsx";
import { useMemo, useState } from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { formatBps, formatShortDate } from "@/components/dashboard/format";
import { ErrorState, Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useDrawerWidth } from "./drawer-width";
import { LangText, type LangProps } from "./fields";
import { SortableRows } from "./panel-sortable";
import { setChoiceText } from "./live-choices";
import { EditorDrawer } from "./editor-bits";

/*
 * The offers a fees section shows under its plans (canvas EditorSectionFees): "Offers shown" with
 * what each one says (its terms and days, what it applies to, when it ends), "Choose offers" for
 * finance staff, and for everyone else the same list locked with the reason. The terms are
 * Finance's (`useSiteOfferChoices`, `GET /marketing/site/offers`); the academy only chooses which
 * show, and types the name a visitor reads. The site never works a discount out: it shows these
 * terms. An offer that has ended (or was switched off) cannot be shown: the server refuses a draft
 * that holds one ("remove it to save"), so the row says so here. Camps an offer names are chosen
 * with the offers (an offer for camps brings the camps Finance lists).
 */

const dayAt = (day: string) => formatShortDate(`${day}T12:00:00`);

type Tr = ReturnType<typeof useT>;

/** What an offer says, in one line: the share or amount off, the days it runs. */
export function offerTerms(o: SiteOfferChoiceView, t: Tr): string {
  const what = o.siblings
    ? o.siblings.secondChildBps === o.siblings.thirdPlusBps
      ? t("console.website.offers.siblingSame", { pct: formatBps(o.siblings.secondChildBps) })
      : t("console.website.offers.siblingDiffer", {
          second: formatBps(o.siblings.secondChildBps),
          more: formatBps(o.siblings.thirdPlusBps),
        })
    : o.discount
      ? t("console.website.offers.off", {
          value:
            o.discount.kind === "percent"
              ? formatBps(o.discount.value)
              : formatMoney({ amountMinor: o.discount.value, currency: o.discount.currency ?? "" }),
        })
      : "";
  const days =
    o.startsOn && o.endsOn
      ? t("console.website.offers.fromTo", { from: dayAt(o.startsOn), to: dayAt(o.endsOn) })
      : o.endsOn
        ? t("console.website.offers.until", { to: dayAt(o.endsOn) })
        : o.startsOn
          ? t("console.website.offers.starts", { from: dayAt(o.startsOn) })
          : "";
  return [what, days].filter(Boolean).join(" · ");
}

/** The name staff gave it, or the sibling rule's own name. */
export const offerName = (o: SiteOfferChoiceView, t: Tr): string =>
  o.type === "sibling" ? t("console.website.offers.siblingName") : o.name;

function AppliesChip({ o }: { o: SiteOfferChoiceView }) {
  const t = useT();
  const names = o.appliesTo.names;
  return (
    <StatusChip
      icon={Tag}
      label={
        o.appliesTo.scope === "all"
          ? t("console.website.offers.appliesAll")
          : o.appliesTo.scope === "camps"
            ? t("console.website.offers.appliesCamps")
            : o.appliesTo.scope === "other"
              ? t("console.website.offers.appliesOther")
              : t("console.website.offers.appliesTo", { names: names.join(", ") })
      }
      tone="default"
    />
  );
}

/** When it ends / starts / ended: only what a person has to know to choose. */
function WhenChip({ o, now }: { o: SiteOfferChoiceView; now: number }) {
  const t = useT();
  if (o.status === "ended")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={
          o.endsOn
            ? t("console.website.offers.endedOn", { date: dayAt(o.endsOn) })
            : t("console.website.offers.ended")
        }
        tone="danger"
      />
    );
  if (o.status === "off")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.website.offers.off.chip")}
        tone="danger"
      />
    );
  if (o.status === "upcoming" && o.startsOn)
    return (
      <StatusChip
        icon={Clock}
        label={t("console.website.offers.startsOn", { date: dayAt(o.startsOn) })}
        tone="warning"
      />
    );
  if (o.endsOn && Date.parse(`${o.endsOn}T23:59:59+04:00`) - now < 21 * 86_400_000)
    return (
      <StatusChip
        icon={Clock}
        label={t("console.website.offers.endsOn", { date: dayAt(o.endsOn) })}
        tone="warning"
      />
    );
  return null;
}

export function FeesOffers({
  section: s,
  onChange,
  ...lp
}: LangProps & {
  section: SiteFeesSection;
  onChange: (next: SiteFeesSection) => void;
}) {
  const t = useT();
  const me = useMe();
  const q = useSiteOfferChoices(true);
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const chosen = s.offers ?? [];
  const data = q.data;
  const byRef = useMemo(() => new Map((data?.offers ?? []).map((o) => [o.ref, o])), [data]);
  const allowed = data?.allowed ?? false;
  const max = data?.limits.offers ?? SITE_V2_LIMITS.offers;
  const campMax = data?.limits.camps ?? SITE_V2_LIMITS.camps;

  if (q.isPending) return <Skeleton aria-busy className="h-32 w-full rounded-lg" />;
  if (q.isError || !data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  // A chosen offer Finance no longer lists (switched off, deleted), or one that has ended, blocks the save.
  const problem = (c: SiteChoice) => {
    const o = byRef.get(c.ref);
    return allowed && (!o || o.status === "ended" || o.status === "off");
  };
  const toFix = chosen.filter(problem).length;

  const apply = (offers: SiteChoice[], campRefs: readonly string[]) =>
    onChange({
      ...s,
      offers: offers.length ? offers : undefined,
      camps: campRefs.length
        ? campRefs.map((ref) => s.camps?.find((c) => c.ref === ref) ?? { ref, label: {} })
        : undefined,
    });

  const choose = (refs: readonly string[]) => {
    const offers = refs.map((ref) => chosen.find((c) => c.ref === ref) ?? { ref, label: {} });
    // Offers for camps bring the camps Finance lists (each one's price is what the offer names).
    const wantsCamps = refs.some((r) => byRef.get(r)?.appliesTo.scope === "camps");
    const campRefs = wantsCamps ? data.camps.map((c) => c.ref).slice(0, campMax) : [];
    apply(offers, campRefs);
  };

  const rows = chosen.map((c) => {
    const o = byRef.get(c.ref);
    const name = c.label[lp.lang] || (o ? offerName(o, t) : c.ref);
    return {
      id: c.ref,
      name,
      content: (
        <div className="grid min-w-0 gap-1.5 py-0.5">
          <b className="type-small truncate">{name}</b>
          {o ? (
            <>
              <span className="type-caption text-muted">{offerTerms(o, t)}</span>
              <span className="flex flex-wrap gap-1.5">
                <AppliesChip o={o} />
                <WhenChip now={now} o={o} />
              </span>
            </>
          ) : allowed ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("console.website.offers.gone")}
              tone="danger"
            />
          ) : null}
          {allowed ? (
            <LangText
              {...lp}
              label={t("console.website.offers.publicName")}
              maxLength={SITE_V2_LIMITS.title}
              value={c.label}
              onChange={(label) =>
                apply(
                  setChoiceText(chosen, c.ref, "label", lp.lang, label[lp.lang] ?? ""),
                  (s.camps ?? []).map((x) => x.ref),
                )
              }
            />
          ) : null}
        </div>
      ),
      end: allowed ? (
        <Button
          isIconOnly
          aria-label={t("console.website.offers.remove", { name })}
          size="sm"
          variant="ghost"
          onPress={() => choose(chosen.filter((x) => x.ref !== c.ref).map((x) => x.ref))}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      ) : (
        <Lock aria-label={t("console.website.offers.locked")} className="size-4 text-muted" />
      ),
    };
  });

  return (
    <section aria-labelledby="fees-offers" className="grid gap-3">
      {!allowed ? (
        <Notice icon={Lock} kind="info">
          <span className="grid gap-1">
            <b className="font-semibold">{t("console.website.offers.lockedTitle")}</b>
            <span>{t("console.website.offers.lockedBody")}</span>
            <span className="text-muted">
              {t("console.website.offers.signedInAs", {
                name: me.data ? `${me.data.user.firstName} ${me.data.user.lastName}`.trim() : "",
              })}
            </span>
          </span>
        </Notice>
      ) : null}
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="type-small font-semibold!" id="fees-offers">
          {t("console.website.offers.shown")}
        </h3>
        <span className="type-caption text-muted">
          {toFix > 0
            ? t("console.website.offers.chosenToFix", { count: chosen.length, fix: toFix })
            : t("console.website.offers.chosen", { count: chosen.length })}
        </span>
      </div>
      <SortableRows
        label={t("console.website.offers.shown")}
        readOnly={!allowed}
        rows={rows}
        onMove={(id, overId) => {
          const from = chosen.findIndex((c) => c.ref === id);
          const to = chosen.findIndex((c) => c.ref === overId);
          if (from < 0 || to < 0) return;
          apply(
            arrayMove(chosen, from, to),
            (s.camps ?? []).map((x) => x.ref),
          );
        }}
      />
      {toFix > 0 ? (
        <p className="type-caption flex items-center gap-1.5 text-danger" role="alert">
          <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
          {t("console.website.offers.endedRemove")}
        </p>
      ) : null}
      <Button fullWidth isDisabled={!allowed} variant="outline" onPress={() => setOpen(true)}>
        {allowed ? (
          <Plus aria-hidden className="size-4" />
        ) : (
          <Lock aria-hidden className="size-4" />
        )}
        {t("console.website.offers.choose")}
      </Button>
      {!allowed ? (
        <p className="type-caption text-muted">{t("console.website.offers.turnedOff")}</p>
      ) : null}
      {toFix > 0 ? (
        <>
          <Notice kind="warning">{t("console.website.offers.lastSavedStay")}</Notice>
          <p className="type-caption flex items-center gap-1.5 text-danger">
            <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
            {t("console.website.announcement.notSaved")}
          </p>
        </>
      ) : null}
      <ChooseOffers
        chosen={chosen.map((c) => c.ref)}
        data={data}
        isOpen={open && allowed}
        max={max}
        onOpenChange={setOpen}
        onUse={(refs) => {
          choose(refs);
          setOpen(false);
        }}
      />
    </section>
  );
}

/** The "Choose offers" drawer (canvas EditorSectionFees "The picker, for finance staff"). */
function ChooseOffers({
  isOpen,
  onOpenChange,
  data,
  chosen,
  max,
  onUse,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  data: SiteOfferChoicesView;
  chosen: readonly string[];
  max: number;
  onUse: (refs: readonly string[]) => void;
}) {
  const t = useT();
  const width = useDrawerWidth("offers", "narrow", "standard");
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const [find, setFind] = useState("");
  const [now] = useState(() => Date.now());
  const refs = picked ?? chosen;
  const query = find.trim().toLowerCase();
  const groups = (["sibling", "promotion", "early_bird"] as const).map((type) => ({
    type,
    offers: data.offers.filter(
      (o) =>
        o.type === type &&
        (!query ||
          `${offerName(o, t)} ${o.appliesTo.names.join(" ")}`.toLowerCase().includes(query)),
    ),
  }));
  const toggle = (o: SiteOfferChoiceView) => {
    if (o.status === "ended" || o.status === "off") return;
    const on = refs.includes(o.ref);
    if (!on && refs.length >= max) return;
    setPicked(on ? refs.filter((r) => r !== o.ref) : [...refs, o.ref]);
  };
  const close = (open: boolean) => {
    if (!open) {
      setPicked(null);
      setFind("");
    }
    onOpenChange(open);
  };
  return (
    <OverlaySheet
      ariaLabel={t("console.website.offers.drawerTitle")}
      isOpen={isOpen}
      size={width.size}
      onOpenChange={close}
    >
      <EditorDrawer
        cancelLabel={t("console.website.hubDomain.cancel")}
        footerStart={
          <span className="type-caption text-muted">
            {t("console.website.offers.chosenUpTo", { count: refs.length, max })}
          </span>
        }
        headerActions={width.button}
        primary={{
          label: t("console.website.offers.use", { count: refs.length }),
          onPress: () => {
            onUse(refs);
            setPicked(null);
            setFind("");
          },
        }}
        subtitle={t("console.website.offers.drawerCrumb")}
        title={t("console.website.offers.drawerTitle")}
      >
        <div className="grid gap-5">
          <SearchField
            fullWidth
            aria-label={t("console.website.offers.find")}
            value={find}
            onChange={setFind}
          >
            <SearchField.Group>
              <SearchField.SearchIcon>
                <Magnifier aria-hidden className="size-4" />
              </SearchField.SearchIcon>
              <SearchField.Input placeholder={t("console.website.offers.find")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {groups.map((g) =>
            g.offers.length ? (
              <section
                key={g.type}
                aria-label={t.dynamic(`console.website.offers.group.${g.type}`, g.type)}
                className="grid gap-2"
              >
                <h3 className="type-caption font-semibold! tracking-wider text-muted uppercase">
                  {t.dynamic(`console.website.offers.group.${g.type}`, g.type)}
                </h3>
                <ul className="grid gap-1">
                  {g.offers.map((o) => {
                    const blocked = o.status === "ended" || o.status === "off";
                    const on = refs.includes(o.ref);
                    const full = !on && refs.length >= max;
                    return (
                      <li key={o.ref}>
                        <button
                          aria-pressed={on}
                          className={clsx(
                            "flex w-full items-start gap-3 rounded-(--r-control) p-2 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
                            on && "bg-accent-soft",
                            !blocked && !full && "[@media(hover:hover)]:hover:bg-surface-secondary",
                            (blocked || full) && "opacity-60",
                          )}
                          disabled={blocked || full}
                          type="button"
                          onClick={() => toggle(o)}
                        >
                          <span
                            aria-hidden
                            className={clsx(
                              "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2",
                              on ? "border-accent bg-accent/15 text-accent" : "border-separator",
                            )}
                          >
                            {on ? <Check className="size-3.5" /> : null}
                          </span>
                          <span className="grid min-w-0 gap-1">
                            <b className="type-small">{offerName(o, t)}</b>
                            <span className="type-caption text-muted">{offerTerms(o, t)}</span>
                            <span className="flex flex-wrap gap-1.5">
                              <AppliesChip o={o} />
                              <WhenChip now={now} o={o} />
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null,
          )}
          {data.offers.length === 0 ? (
            <p className="type-small text-muted">{t("console.website.offers.none")}</p>
          ) : null}
          <p className="type-caption text-muted">{t("console.website.offers.pickerNote")}</p>
        </div>
      </EditorDrawer>
    </OverlaySheet>
  );
}
