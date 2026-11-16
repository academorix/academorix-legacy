import type { PublicLicence, PublicRegisterCard, SportKey } from "@academorix/oversight-api";
import { useRegisterSearch } from "@academorix/oversight-api/react";
import { Magnifier } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Label, SearchField } from "@heroui/react";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { BandChip, LicenceChip, QueryState } from "@/components/kit";
import { LazyOversightMap, type MapPin } from "@/components/map";
import { Notice } from "@/components/notice";
import { Picker } from "@/components/picker";
import { Ltr } from "@/components/public-layout";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { usePublicContext, usePublicWords } from "@/lib/public";

/*
 * The public register (design canvas, boards PubRegister and PubPhoneAr): "Check a sports
 * academy". Anyone may open it; nobody is signed in. A card says the academy's name, where it
 * is, its sports and ages, the state of its licence, the band as a word and the last final
 * inspection report. Never a score, never a number about children or staff: the server sends
 * none, and this screen prints only what arrives.
 */

const ALL = "all";
const STEP = 6;
const MOST = 100;

/** The date that goes with a public licence: valid to, or paused until, with the appeal in words. */
export function usePublicLicenceLine() {
  const { t } = useI18n();
  const { date } = useFmt();
  return (licence: PublicLicence) => {
    const parts: string[] = [];
    if (licence.status === "paused" && licence.pausedUntil)
      parts.push(t("oversight.licence.until", { date: date(licence.pausedUntil) }));
    else if (licence.validTo)
      parts.push(t("oversight.licence.validTo", { date: date(licence.validTo) }));
    if (licence.appealInProgress) parts.push(t("oversight.public.card.appeal"));
    return parts.join(" · ");
  };
}

/** Whether the screen is wide enough for the map beside the results. */
function useWide(): boolean {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setWide(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return wide;
}

function Card({ card }: { card: PublicRegisterCard }) {
  const { t, td, text } = useI18n();
  const { date, list } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const licenceLine = usePublicLicenceLine();
  const name = text(card.name);
  const where =
    card.areaIds.length > 1 ? list(card.areaIds.map(names.area)) : names.area(card.areaId);
  return (
    <li className="space-y-3 rounded-surface bg-surface p-4 shadow-surface">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="type-section-title">{name}</h3>
          <p className="text-sm text-muted">
            {where} · {list(card.sports.map((s) => td(`oversight.sport.${s}`, s)))} ·{" "}
            {t("oversight.public.card.ages", { from: card.ages.from, to: card.ages.to })}
          </p>
        </div>
        {/* No band word before the authority's first full cycle: none arrives. */}
        {card.band ? <BandChip band={card.band} /> : null}
      </div>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-muted">{t("oversight.public.card.licence")}</dt>
          <dd className="space-y-0.5">
            <LicenceChip status={card.licence.status} />
            <span className="block">{licenceLine(card.licence)}</span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted">{t("oversight.public.card.number")}</dt>
          <dd>
            <Ltr>{card.licence.number}</Ltr>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted">{t("oversight.public.card.lastInspection")}</dt>
          <dd>
            {card.lastInspection
              ? `${date(card.lastInspection.date)} · ${td(
                  `oversight.publicResult.${card.lastInspection.result}`,
                  card.lastInspection.result,
                )}`
              : t("oversight.public.card.noInspection")}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted">
          {t("oversight.drawer.branches", { count: card.branches })}
        </span>
        <Button
          aria-label={t("oversight.public.card.viewLabel", { name })}
          className="min-h-11"
          variant="secondary"
          onPress={() => void navigate(`/register/${card.slug}`)}
        >
          {t("oversight.public.card.view")}
        </Button>
      </div>
    </li>
  );
}

/** "What the words mean": the licence states and the band words a card can show. */
function Words({ authority, bands }: { authority: string; bands: boolean }) {
  const { t, band } = useI18n();
  const rows: readonly (readonly [string, string])[] = [
    [t("oversight.licence.status.licensed"), t("oversight.public.words.licensed", { authority })],
    [
      t("oversight.licence.status.conditions"),
      t("oversight.public.words.conditions", { authority }),
    ],
    [t("oversight.licence.status.paused"), t("oversight.public.words.paused")],
    // The band words are explained once the register shows them.
    ...(bands
      ? ([
          [band("meets"), t("oversight.public.words.meets", { authority })],
          [band("improving"), t("oversight.public.words.improving")],
          [band("below"), t("oversight.public.words.below", { authority })],
          [band("provisional"), t("oversight.public.words.provisional")],
        ] as const)
      : []),
  ];
  return (
    <section
      className="scroll-mt-4 rounded-surface bg-surface p-4 shadow-surface sm:p-5"
      id="words"
    >
      <h2 className="type-section-title mb-3">{t("oversight.public.words.title")}</h2>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {rows.map(([word, meaning]) => (
          <div key={word}>
            <dt className="font-semibold">{word}</dt>
            <dd className="text-muted">{meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function PublicRegisterScreen() {
  const { t, td, text } = useI18n();
  const { n, date, time } = useFmt();
  const names = useNames();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const wide = useWide();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();

  const q = params.get("q") ?? "";
  const sport = context.sports.find((s) => s === params.get("sport")) ?? null;
  const areaId = context.profile.areas.find((a) => a.id === params.get("area"))?.id ?? null;
  const limit = Math.min(MOST, Math.max(STEP, Number(params.get("n")) || STEP));
  const [typed, setTyped] = useState(q);
  // The address changed under the field (Back, a cleared filter): the field follows it.
  const [seenQ, setSeenQ] = useState(q);
  if (seenQ !== q) {
    setSeenQ(q);
    setTyped(q);
  }

  /** A changed search starts again from the first results. */
  const set = (patch: { q?: string; sport?: SportKey | null; area?: string | null }) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("n");
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    set({ q: typed.trim() });
  };
  const clear = () => {
    setTyped("");
    setParams({}, { replace: true });
  };

  const search = useRegisterSearch({
    q: q || undefined,
    sport: sport ?? undefined,
    areaId: areaId ?? undefined,
    limit,
  });

  // "What the words mean" is linked from the footer of every public page.
  const ready = search.data !== undefined;
  useEffect(() => {
    if (ready && hash === "#words") document.getElementById("words")?.scrollIntoView();
  }, [ready, hash]);

  const areaOptions = [
    { id: ALL, label: t("oversight.public.search.allAreas") },
    ...[...context.profile.areas]
      .sort((a, b) => a.level - b.level || text(a.name).localeCompare(text(b.name)))
      .map((a) => ({ id: a.id, label: text(a.name) })),
  ];
  const sportOptions = [
    { id: ALL, label: t("oversight.public.search.allSports") },
    ...context.sports.map((s) => ({ id: s, label: td(`oversight.sport.${s}`, s) })),
  ];

  return (
    <div className="space-y-6">
      <header className="max-w-3xl space-y-2">
        <h1 className="type-page-title">{t("oversight.public.search.title")}</h1>
        <p className="text-muted">
          {t("oversight.public.search.intro", {
            authority: words.authority,
            from: context.profile.ages.from,
            to: context.profile.ages.to,
          })}
        </p>
      </header>

      <form
        aria-label={t("oversight.public.search.form")}
        className="grid items-end gap-3 rounded-surface bg-surface p-4 shadow-surface sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
        role="search"
        onSubmit={submit}
      >
        <SearchField fullWidth value={typed} variant="secondary" onChange={setTyped}>
          <Label>{t("oversight.public.search.label")}</Label>
          <SearchField.Group className="min-h-11">
            <SearchField.SearchIcon />
            <SearchField.Input
              className="text-base"
              placeholder={t("oversight.public.search.placeholder")}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <Picker
          label={t("oversight.public.search.area")}
          options={areaOptions}
          value={areaId ?? ALL}
          onChange={(id) => set({ area: id && id !== ALL ? id : null })}
        />
        <Picker
          label={t("oversight.public.search.sport")}
          options={sportOptions}
          value={sport ?? ALL}
          onChange={(id) => set({ sport: context.sports.find((s) => s === id) ?? null })}
        />
        <Button className="min-h-11" type="submit" variant="primary">
          <Magnifier aria-hidden className="size-4" />
          {t("oversight.public.search.submit")}
        </Button>
      </form>

      {context.standardsResults.shown ? null : (
        <Notice role="note" title={t("oversight.public.firstCycle.title")}>
          {t("oversight.public.firstCycle.body", {
            authority: words.authority,
            date: date(context.standardsResults.from),
          })}
        </Notice>
      )}

      <QueryState query={search} rows={6}>
        {(page) => {
          const pins: MapPin[] = page.items.flatMap((card) =>
            card.places.map((at, i) => ({
              id: `${card.slug}:${i}`,
              at,
              kind: "branch" as const,
              band: card.band ?? undefined,
              label: t("oversight.public.results.pin", {
                name: text(card.name),
                area: names.area(card.areaIds[i] ?? card.areaId),
              }),
            })),
          );
          if (page.items.length === 0)
            return (
              <EmptyState>
                <EmptyState.Header>
                  <EmptyState.Title>{t("oversight.public.empty.title")}</EmptyState.Title>
                  <EmptyState.Description>
                    {q
                      ? t("oversight.public.empty.query", { q })
                      : t("oversight.public.empty.filters")}{" "}
                    {t("oversight.public.empty.call")} <Ltr>{context.contact.phone}</Ltr> (
                    {words.hours}). {t("oversight.public.empty.everyReport")}
                  </EmptyState.Description>
                </EmptyState.Header>
                <EmptyState.Content>
                  <Button className="min-h-11" variant="secondary" onPress={clear}>
                    {t("oversight.public.search.clear")}
                  </Button>
                </EmptyState.Content>
              </EmptyState>
            );
          return (
            <section aria-labelledby="results-title" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="type-section-title" id="results-title">
                  {t("oversight.public.results.count", { count: page.total })}
                </h2>
                <p className="text-sm text-muted">
                  {t("oversight.public.updated", {
                    date: date(page.updatedAt),
                    time: time(page.updatedAt),
                  })}
                </p>
              </div>
              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="space-y-3">
                  <ul aria-label={t("oversight.public.results.list")} className="space-y-3">
                    {page.items.map((card) => (
                      <Card key={card.slug} card={card} />
                    ))}
                  </ul>
                  <p className="text-sm text-muted" role="status">
                    {t("oversight.public.results.shown", {
                      shown: n(page.items.length),
                      total: n(page.total),
                    })}
                    {!page.nextCursor && page.items.length < page.total
                      ? ` · ${t("oversight.public.results.sample", { shown: n(page.items.length) })}`
                      : ""}
                  </p>
                  {page.nextCursor && limit < MOST ? (
                    <Button
                      fullWidth
                      className="min-h-11"
                      isPending={search.isFetching}
                      variant="secondary"
                      onPress={() =>
                        setParams(
                          (prev) => {
                            const next = new URLSearchParams(prev);
                            next.set("n", String(Math.min(MOST, limit + STEP)));
                            return next;
                          },
                          { replace: true, preventScrollReset: true },
                        )
                      }
                    >
                      {t("oversight.public.results.more")}
                    </Button>
                  ) : null}
                </div>
                {wide ? (
                  <div className="sticky top-4 h-[32rem] overflow-hidden rounded-surface shadow-surface">
                    <LazyOversightMap
                      ariaLabel={t("oversight.public.results.map")}
                      pins={pins}
                      view={context.profile.map}
                    />
                  </div>
                ) : null}
              </div>
            </section>
          );
        }}
      </QueryState>

      <Words authority={words.authority} bands={context.standardsResults.shown} />
    </div>
  );
}
