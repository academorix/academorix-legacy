import type {
  OversightSession,
  PackGroup,
  PackStandardRow,
  StandardPackCard,
  StandardPackView,
  StandardVerifier,
} from "@academorix/oversight-api";
import { useStandardPack, useStandardPacks } from "@academorix/oversight-api/react";
import { Button, Disclosure, Label, SearchField, Switch } from "@heroui/react";
import { CodeCompare } from "@gravity-ui/icons";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { GateChip, Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { AsOfLine, Loading, Panel, QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice/notice";
import { StandardVersionsSheet } from "@/components/standard-versions-sheet/standard-versions-sheet";
import { Pressable } from "@/components/pressable/pressable";
import {
  ChangedChip,
  PackStatusChip,
  StandardsTabs,
  useStandardWords,
} from "@/components/standards-kit/standards-kit";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Standards (design canvas, boards CcStandards and CcPackPublish): what academies must meet, as
 * versioned packs. The pack in force, the draft of the next version and another authority's
 * pack the officials may read; the chosen pack's standards pillar by pillar. Publishing the
 * draft opens as a route drawer at `/standards/publish`. A pack is a short fixed document: the
 * find box, the two filters and "Gates only" narrow what is shown of it, and nothing here
 * counts children.
 */

const PackPublishSheet = lazy(async () => ({
  default: (await import("@/components/pack-publish-sheet/pack-publish-sheet")).PackPublishSheet,
}));

const SOURCES = [
  "system",
  "document",
  "registry",
  "declaration",
  "inspection",
  "survey",
  "owner_record",
] as const;

function PackCard({
  card,
  isSelected,
  onPress,
}: {
  card: StandardPackCard;
  isSelected: boolean;
  onPress: () => void;
}) {
  const { t, text } = useI18n();
  const { n, date, time } = useFmt();
  const foreign = card.status === "foreign";
  const name = text(card.name);
  return (
    <Pressable
      className="h-full w-full rounded-surface border border-separator bg-surface p-4 text-start"
      isSelected={isSelected}
      label={t(`oversight.standards.cardLabel.${card.status}`, { name, version: card.version })}
      look="card"
      onPress={onPress}
    >
      <span className="flex h-full flex-col items-start gap-1.5">
        <PackStatusChip status={card.status} />
        <span className="font-semibold">{name}</span>
        <span className="text-sm text-muted">
          {foreign && card.owner
            ? t("oversight.standards.card.foreign", {
                version: card.version,
                owner: text(card.owner),
              })
            : card.status === "in_force" && card.inForceFrom
              ? t("oversight.standards.card.inForce", {
                  version: card.version,
                  date: date(card.inForceFrom),
                })
              : t(
                  card.status === "published"
                    ? "oversight.standards.card.published"
                    : "oversight.standards.card.draft",
                  { version: card.version, date: date(card.takesEffect ?? "") },
                )}
        </span>
        <span className="text-xs text-muted">
          {foreign
            ? t("oversight.standards.card.foreignCounts", {
                standards: n(card.standards),
                academies: n(card.academies),
                sport: card.sport ? t(`oversight.sport.${card.sport}`) : "",
              })
            : card.changes !== undefined && card.savedAt && card.savedBy
              ? t("oversight.standards.card.saved", {
                  changes: card.changes,
                  time: time(card.savedAt),
                  name: text(card.savedBy.name),
                })
              : t("oversight.standards.card.counts", {
                  standards: n(card.standards),
                  pillars: n(card.pillars ?? 0),
                  gates: n(card.gates),
                  academies: n(card.academies),
                })}
        </span>
      </span>
    </Pressable>
  );
}

function useColumns(view: StandardPackView): SummaryColumn<PackStandardRow>[] {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useStandardWords();
  const sentence = useTextRef();
  const foreign = view.pack.status === "foreign";
  const weightOf = new Map(
    view.groups.flatMap((g) => g.standards.map((s) => [s.id, g.weight] as const)),
  );
  return [
    {
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: (row) => (
        <span className="flex min-w-56 flex-col items-start gap-0.5">
          {row.canOpen ? (
            <Pressable href={`/standards/${encodeURIComponent(row.id)}`} look="text">
              {words.title(row, foreign)}
            </Pressable>
          ) : (
            <span>{words.title(row, foreign)}</span>
          )}
          <span className="font-mono text-xs font-normal text-muted">
            <Ltr>{row.key}</Ltr>
          </span>
          {row.appliesNote ? (
            <span className="text-xs font-normal text-muted">
              {sentence("oversight.standards.", row.appliesNote)}
            </span>
          ) : null}
          {row.changed ? <ChangedChip /> : null}
        </span>
      ),
    },
    {
      id: "evidence",
      header: t("oversight.standards.col.evidence"),
      cell: (row) => words.source(row.source),
    },
    {
      id: "renewal",
      header: t("oversight.standards.col.renewal"),
      cell: (row) => words.renewal(row.renewal),
    },
    ...(foreign
      ? []
      : [
          {
            id: "points",
            header: t("oversight.standards.col.points"),
            align: "end" as const,
            cell: (row: PackStandardRow) =>
              row.weight === null ? null : (
                <span className="tabular-nums">
                  {n(row.weight)}{" "}
                  <span className="text-muted">
                    {t("oversight.common.ofTotal", { total: n(weightOf.get(row.id) ?? 0) })}
                  </span>
                </span>
              ),
          },
        ]),
    {
      id: "gate",
      header: t("oversight.standard.gate"),
      cell: (row) =>
        row.gate ? (
          <GateChip />
        ) : (
          <span className="text-muted">{t("oversight.standards.gate.no")}</span>
        ),
    },
    {
      id: "verifier",
      header: t("oversight.standards.col.verifier"),
      cell: (row) => words.verifiers(row.verifiers),
    },
  ];
}

function PillarGroup({
  group,
  rows,
  columns,
  isExpanded,
  onExpandedChange,
}: {
  group: PackGroup;
  rows: readonly PackStandardRow[];
  columns: readonly SummaryColumn<PackStandardRow>[];
  isExpanded: boolean;
  onExpandedChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useStandardWords();
  const navigate = useNavigate();
  const name = group.pillar ? t(`oversight.pillar.${group.pillar}`) : "";
  return (
    <Disclosure
      className="rounded-surface border border-separator"
      isExpanded={isExpanded}
      onExpandedChange={onExpandedChange}
    >
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-surface px-3 py-2 text-start">
          <Disclosure.Indicator className="ms-0 shrink-0" />
          <span className="font-semibold">{name}</span>
          <span className="text-sm text-muted">
            {t("oversight.standards.pillarLine", {
              points: n(group.weight ?? 0),
              standards: group.standards.length,
              gates: group.gates,
            })}
          </span>
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="px-3 pt-0 pb-3">
          <SummaryTable
            caption={t("oversight.scorecard.standardsOf", { pillar: name })}
            columns={columns}
            getRowId={(s) => s.id}
            minWidth={880}
            rowOpens={(s) => s.canOpen}
            rowTitle={(s) => words.title(s)}
            rows={rows}
            onRowAction={(s) => void navigate(`/standards/${encodeURIComponent(s.id)}`)}
          />
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

function PackPanel({ view, onDraft }: { view: StandardPackView; onDraft: () => void }) {
  const { t, text } = useI18n();
  const { n, date, time } = useFmt();
  const navigate = useNavigate();
  const words = useStandardWords();
  const sentence = useTextRef();
  const columns = useColumns(view);
  const [params, setParams] = useSearchParams();
  const { pack } = view;
  const foreign = pack.status === "foreign";

  // What is typed stays in this component: never in the address bar or the history.
  const [q, setQ] = useState("");
  const source = SOURCES.find((s) => s === params.get("source"));
  const verifiers = [
    ...new Set(view.groups.flatMap((g) => g.standards.flatMap((s) => s.verifiers))),
  ];
  const verifier = verifiers.find((v) => v === params.get("verifier"));
  const gatesOnly = params.get("gates") === "1";
  const set = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const words_ = q.trim().toLowerCase();
  const matches = (row: PackStandardRow) =>
    (!gatesOnly || row.gate) &&
    (!source || row.source === source) &&
    (!verifier || row.verifiers.includes(verifier)) &&
    (!words_ ||
      row.key.toLowerCase().includes(words_) ||
      words.title(row, foreign).toLowerCase().includes(words_));
  const groups = view.groups
    .map((g) => ({ group: g, rows: g.standards.filter(matches) }))
    .filter((g) => g.rows.length > 0);
  const total = view.groups.reduce((sum, g) => sum + g.standards.length, 0);

  // A draft opens on what it changes; a pack in force opens whole.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        view.groups
          .filter((g) => !view.draft || g.standards.some((s) => s.changed))
          .map((g) => g.pillar ?? ""),
      ),
  );
  const toggle = (key: string, next: boolean) =>
    setOpen((prev) => {
      const out = new Set(prev);
      if (next) out.add(key);
      else out.delete(key);
      return out;
    });
  const folded = groups.filter((g) => !open.has(g.group.pillar ?? "")).length;
  const shown = groups
    .filter((g) => open.has(g.group.pillar ?? ""))
    .reduce((sum, g) => sum + g.rows.length, 0);

  const sourcesHere = SOURCES.filter((s) =>
    view.groups.some((g) => g.standards.some((row) => row.source === s)),
  );
  const filters: ResourceFilter[] = [
    {
      id: "source",
      label: t("oversight.standards.col.evidence"),
      allLabel: t("oversight.standards.filter.allEvidence"),
      options: sourcesHere.map((s) => ({ id: s, label: words.source(s) })),
      value: source ?? ALL,
      onChange: (value) => set({ source: value === ALL ? null : value }),
    },
    {
      id: "verifier",
      label: t("oversight.standards.col.verifier"),
      allLabel: t("oversight.standards.filter.allVerifiers"),
      options: verifiers.map((v: StandardVerifier) => ({ id: v, label: words.verifier(v) })),
      value: verifier ?? ALL,
      onChange: (value) => set({ verifier: value === ALL ? null : value }),
    },
  ];

  const publication = view.publication;
  const action = view.draft ? (
    view.can.publish ? (
      <Button size="sm" variant="primary" onPress={() => void navigate("/standards/publish")}>
        {t("oversight.standards.publish.action", { version: pack.version })}
      </Button>
    ) : publication ? (
      <Button
        size="sm"
        variant={view.can.approve ? "primary" : "secondary"}
        onPress={() => void navigate("/standards/publish")}
      >
        {view.can.approve
          ? t("oversight.standards.publish.reviewAction")
          : t("oversight.standards.publish.seeAction")}
      </Button>
    ) : null
  ) : pack.status === "in_force" && view.can.draftChange ? (
    <Button size="sm" variant="secondary" onPress={onDraft}>
      {t("oversight.standards.draftChange")}
    </Button>
  ) : null;

  return (
    <Panel
      aside={action}
      title={
        foreign
          ? t("oversight.standards.pack.foreignTitle", {
              name: text(pack.name),
              version: pack.version,
            })
          : view.draft
            ? t("oversight.standards.pack.draftTitle", { version: pack.version })
            : t("oversight.standards.pack.title", { version: pack.version })
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
          <PackStatusChip status={pack.status} />
          <span>
            {foreign && pack.inForceFrom
              ? t("oversight.standards.pack.foreignLine", {
                  date: date(pack.inForceFrom),
                  sport: pack.sport ? t(`oversight.sport.${pack.sport}`) : "",
                })
              : view.draft
                ? t("oversight.standards.pack.draftLine", {
                    changes: view.draft.changes.length,
                    against: view.draft.against,
                    unchanged: n(view.draft.unchanged),
                  })
                : t("oversight.standards.pack.line", {
                    standards: n(total),
                    pillars: n(view.groups.length),
                    gates: n(pack.gates),
                    points: n(view.points ?? 0),
                  })}
          </span>
        </div>

        {view.foreign ? (
          <Notice
            kind="info"
            title={t("oversight.standards.foreign.notice", { owner: text(view.foreign.owner) })}
          />
        ) : publication ? (
          <Notice
            kind={publication.status === "published" ? "success" : "info"}
            title={
              publication.status === "published"
                ? t("oversight.standards.publication.published", {
                    version: pack.version,
                    date: date(publication.takesEffect),
                    name: text(publication.approver.name),
                  })
                : t("oversight.standards.publication.waiting", {
                    version: pack.version,
                    name: text(publication.approver.name),
                  })
            }
          />
        ) : null}

        {view.draft?.changes.length ? (
          <ul className="space-y-2 text-sm">
            {view.draft.changes.map((c) => (
              <li key={`${c.key}-${c.field}`} className="rounded-control bg-surface-secondary p-3">
                <p className="font-medium">
                  {words.title(c)} ·{" "}
                  <span className="font-normal">
                    {t("oversight.standards.change.fromTo", {
                      before: sentence("oversight.standards.", c.before),
                      after: sentence("oversight.standards.", c.after),
                    })}
                  </span>
                </p>
                <p className="text-muted">{sentence("oversight.standards.", c.effect)}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <OfficialLine official={c.by} />
                </p>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center gap-2" role="search">
          <SearchField
            aria-label={t("oversight.standards.find")}
            className="w-full sm:w-72"
            value={q}
            variant="secondary"
            onChange={setQ}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                className="text-base sm:text-sm"
                placeholder={t("oversight.standards.find")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <Filters
            filters={filters}
            onClearAll={() => {
              setQ("");
              set({ source: null, verifier: null, gates: null });
            }}
          />
          <Switch
            isSelected={gatesOnly}
            size="sm"
            onChange={(next: boolean) => set({ gates: next ? "1" : null })}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label className="text-sm">{t("oversight.standards.gatesOnly")}</Label>
            </Switch.Content>
          </Switch>
          <span className="ms-auto">
            <AsOfLine at={view.workedOutAt}>
              {t("oversight.standards.countedAt", { time: time(view.workedOutAt) })}
            </AsOfLine>
          </span>
        </div>

        {groups.length === 0 ? (
          <EmptyState
            action={
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  setQ("");
                  set({ source: null, verifier: null, gates: null });
                }}
              >
                {t("oversight.standards.clear")}
              </Button>
            }
            title={t("oversight.standards.noMatch.title")}
            why={t("oversight.standards.noMatch.why")}
          />
        ) : foreign ? (
          <SummaryTable
            caption={text(pack.name)}
            columns={columns}
            getRowId={(s) => s.id}
            minWidth={820}
            rowOpens={(s) => s.canOpen}
            rowTitle={(s) => words.title(s, true)}
            rows={groups[0]!.rows}
            onRowAction={(s) => void navigate(`/standards/${encodeURIComponent(s.id)}`)}
          />
        ) : (
          <div className="space-y-2">
            {groups.map(({ group, rows }) => (
              <PillarGroup
                key={group.pillar}
                columns={columns}
                group={group}
                isExpanded={open.has(group.pillar ?? "")}
                rows={rows}
                onExpandedChange={(next) => toggle(group.pillar ?? "", next)}
              />
            ))}
          </div>
        )}

        {foreign && view.foreign ? (
          <p className="text-sm text-muted">
            {t("oversight.standards.foreign.foot", {
              standards: n(total),
              gates: n(pack.gates),
              name: text(view.foreign.contact.name),
              role: sentence("oversight.standards.", view.foreign.contact.role),
            })}
          </p>
        ) : groups.length ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span>
              {t("oversight.standards.shown", {
                shown: n(shown),
                total: n(total),
                folded,
              })}
            </span>
            {folded > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setOpen(new Set(view.groups.map((g) => g.pillar ?? "")))}
              >
                {t("oversight.standards.showAll", { total: n(total) })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

export function StandardsScreen({
  session,
  publishing = false,
}: {
  session: OversightSession;
  /** `/standards/publish`: the draft with the publish drawer over it. */
  publishing?: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const routeSheet = useRouteSheet();
  const comparing = routeSheet.sheet?.name === "standard-versions";
  const packs = useStandardPacks();
  const draft = packs.data?.packs.find((p) => p.status !== "in_force" && p.status !== "foreign");
  const wanted = publishing ? draft?.id : (params.get("pack") ?? undefined);
  const chosen =
    packs.data?.packs.find((p) => p.id === wanted) ?? (publishing ? draft : packs.data?.packs[0]);
  const pack = useStandardPack(chosen?.id ?? null);
  const choose = (id: string) =>
    setParams(
      () => {
        // Another pack is another document: its find box and filters start empty.
        const next = new URLSearchParams();
        next.set("pack", id);
        return next;
      },
      { replace: true },
    );

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <Button size="sm" variant="ghost" onPress={() => routeSheet.open("standard-versions")}>
            <CodeCompare aria-hidden className="size-4" />
            {t("oversight.standards.compare.action")}
          </Button>
        }
        description={t("oversight.standards.subtitle", { authority: session.authority.shortName })}
        title={t("oversight.nav.standards")}
      />
      <StandardsTabs current="packs" packs={packs.data ? 2 : undefined} rules={packs.data?.rules}>
        <QueryState query={packs} rows={4}>
          {(data) => (
            <ul aria-label={t("oversight.standards.packs")} className="grid gap-3 md:grid-cols-3">
              {data.packs.map((card) => (
                <li key={card.id}>
                  <PackCard
                    card={card}
                    isSelected={card.id === chosen?.id}
                    onPress={() => {
                      if (publishing) void navigate(`/standards?pack=${card.id}`);
                      else choose(card.id);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </QueryState>
        {chosen ? (
          <QueryState query={pack} rows={8}>
            {(view) => (
              <PackPanel
                key={view.pack.id}
                view={view}
                onDraft={() => {
                  if (draft) choose(draft.id);
                }}
              />
            )}
          </QueryState>
        ) : null}
      </StandardsTabs>
      {comparing ? <StandardVersionsSheet onClose={routeSheet.close} /> : null}
      {publishing && chosen ? (
        <Suspense fallback={<Loading rows={4} />}>
          <PackPublishSheet onClose={() => void navigate(`/standards?pack=${chosen.id}`)} />
        </Suspense>
      ) : null}
    </PageShell>
  );
}
