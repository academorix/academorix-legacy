import { notify } from "@/components/platform";
import { useAdminSports, useAdminTeams, useCreateCompetition } from "@academorix/api/react";
import {
  COMPETITION_FORMAT_LABEL,
  GALA_EVENTS,
  MAX_GROUPS,
  sport,
  type CompetitionFormat,
  type Id,
  type SportKey,
} from "@academorix/domain";
import { useMemo } from "react";

import { CreateFlow, defineCreateFlow } from "../flows";
import { useT } from "@/components/i18n/i18n";
import { formatLabel, sportLabel } from "../sports-labels";

// --- new competition (focus flow): the form that generates the competition and its fixtures --------

type CompetitionValues = {
  name: string;
  sportKey: string | null;
  format: string | null;
  ageGroup: string;
  organiser: string;
  ourTeams: string[];
  otherClubs: string;
  firstFixtureAt: string | null;
  intervalDays: number | null;
  durationMin: number | null;
  venue: string;
  doubleRoundRobin: boolean;
  galaEvents: string[];
  groups: number | null;
};

interface CompetitionData {
  /** The academy's enabled sports, in the order the sports page lists them. */
  sports: readonly SportKey[];
  teams: readonly { id: string; name: string; sportKey: SportKey; ageGroup: string }[];
}

const clubsOf = (v: CompetitionValues) =>
  v.otherClubs
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

function useCompetitionFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<CompetitionValues, CompetitionData>({
        id: "competition.create",
        resource: "competition-admin",
        tier: "focus",
        module: "M11",
        title: t("console.rest.competition.new"),
        description: t("console.rest.competition.flowDescription"),
        submitLabel: t("console.rest.competition.create"),
        review: true,
        // The academy's first enabled sport (none: the field starts empty and is required) and
        // its first format. The registry holds no match length, so the duration starts blank.
        initialValues: (d) => {
          const first = d.sports[0] ?? null;
          return {
            name: "",
            sportKey: first,
            format: first ? (sport(first).competition.formats[0] ?? null) : null,
            ageGroup: "",
            organiser: "",
            ourTeams: [],
            otherClubs: "",
            firstFixtureAt: null,
            intervalDays: 7,
            durationMin: null,
            venue: "",
            doubleRoundRobin: false,
            galaEvents: ["50_free", "50_back", "50_breast", "50_fly"],
            groups: 1,
          };
        },
        steps: [
          {
            id: "details",
            title: t("console.rest.competition.step.details"),
            fields: (d, v) => [
              {
                kind: "text",
                name: "name",
                label: t("console.rest.competition.field.name"),
                required: true,
                placeholder: t("console.rest.competition.field.namePlaceholder"),
              },
              {
                kind: "select",
                name: "sportKey",
                label: t("console.rest.competition.field.sport"),
                required: true,
                options: d.sports.map((k) => ({ id: k, label: sportLabel(t, k) })),
              },
              {
                kind: "select",
                name: "format",
                label: t("console.rest.competition.col.format"),
                required: true,
                options: sport(v.sportKey ?? "generic").competition.formats.map((f) => ({
                  id: f,
                  label: formatLabel(t, f, COMPETITION_FORMAT_LABEL[f]),
                })),
              },
              {
                kind: "text",
                name: "ageGroup",
                label: t("console.rest.competition.field.ageGroup"),
                placeholder: "U10",
              },
              {
                kind: "text",
                name: "organiser",
                label: t("console.rest.competition.field.organiser"),
                placeholder: t("console.rest.competition.field.organiserPlaceholder"),
              },
            ],
            validate: (v): Record<string, string> =>
              v.sportKey &&
              v.format &&
              !(sport(v.sportKey as SportKey).competition.formats as readonly string[]).includes(
                v.format,
              )
                ? {
                    format: t("console.rest.competition.error.format", {
                      sport: sportLabel(t, v.sportKey as SportKey),
                      format: v.format,
                    }),
                  }
                : {},
          },
          {
            id: "teams",
            title: t("console.rest.competition.step.teams"),
            fields: (d, v) => [
              {
                kind: "multiselect",
                name: "ourTeams",
                label: t("console.rest.competition.col.ourTeams"),
                required: true,
                options: d.teams
                  .filter((team) => team.sportKey === v.sportKey)
                  .map((team) => ({ id: team.id, label: `${team.name} · ${team.ageGroup}` })),
              },
              {
                kind: "textarea",
                name: "otherClubs",
                label: t("console.rest.competition.field.otherClubs"),
                description: t("console.rest.competition.field.otherClubsHint"),
              },
            ],
            validate: (v): Record<string, string> => {
              const clubs = clubsOf(v);
              if (v.ourTeams.length === 0)
                return { ourTeams: t("console.rest.competition.error.ourTeams") };
              if (v.format !== "gala" && v.ourTeams.length + clubs.length < 2)
                return { otherClubs: t("console.rest.competition.error.otherClubs") };
              if (new Set(clubs.map((c) => c.toLowerCase())).size !== clubs.length)
                return { otherClubs: t("console.rest.competition.error.clubOnce") };
              return {};
            },
            summarize: (v, d) => [
              {
                label: t("console.rest.competition.col.ourTeams"),
                value: v.ourTeams
                  .map((id) => d.teams.find((team) => team.id === id)?.name ?? id)
                  .join(", "),
              },
              {
                label: t("console.rest.competition.otherClubs"),
                value: clubsOf(v).join(", ") || "—",
              },
            ],
          },
          {
            id: "schedule",
            title: t("console.rest.competition.schedule"),
            fields: (_d, v) => [
              {
                kind: "datetime",
                name: "firstFixtureAt",
                label: t("console.rest.competition.field.firstFixture"),
                required: true,
              },
              {
                kind: "number",
                name: "intervalDays",
                label: t("console.rest.competition.field.interval"),
                min: 1,
                max: 60,
                required: true,
              },
              {
                kind: "number",
                name: "durationMin",
                label: t("console.rest.competition.field.duration"),
                min: 20,
                max: 600,
                required: true,
              },
              {
                kind: "text",
                name: "venue",
                label: t("console.rest.competition.field.venue"),
                placeholder: t("console.rest.competition.field.venuePlaceholder"),
              },
              ...(v.format === "league"
                ? [
                    {
                      kind: "switch" as const,
                      name: "doubleRoundRobin",
                      label: t("console.rest.competition.field.homeAway"),
                    },
                  ]
                : []),
              ...(v.format === "tournament"
                ? [
                    {
                      kind: "number" as const,
                      name: "groups",
                      label: t("console.rest.competition.field.groups"),
                      description: t("console.rest.competition.field.groupsHint"),
                      min: 1,
                      max: MAX_GROUPS,
                    },
                  ]
                : []),
              ...(v.format === "gala"
                ? [
                    {
                      kind: "multiselect" as const,
                      name: "galaEvents",
                      label: t("console.rest.competition.field.galaEvents"),
                      options: Object.entries(GALA_EVENTS).map(([k, e]) => ({
                        id: k,
                        label: e.label,
                      })),
                    },
                  ]
                : []),
            ],
          },
        ],
      }),
    [t],
  );
}

export function CompetitionCreateRoute() {
  const t = useT();
  const competitionFlow = useCompetitionFlow();
  const teams = useAdminTeams();
  const sports = useAdminSports();
  const create = useCreateCompetition();
  const data = useMemo(
    (): CompetitionData | undefined =>
      teams.data && sports.data
        ? {
            sports: sports.data.sports.filter((r) => r.enabled).map((r) => r.sportKey),
            teams: teams.data
              .filter((r) => r.team.status === "active")
              .map((r) => ({
                id: r.team.id,
                name: r.team.name,
                sportKey: r.team.sportKey,
                ageGroup: r.team.ageGroup,
              })),
          }
        : undefined,
    [teams.data, sports.data],
  );
  return (
    <CreateFlow
      data={data}
      flow={competitionFlow}
      onSubmit={async (v: CompetitionValues, { idempotencyKey }) => {
        const first = new Date(v.firstFixtureAt!).toISOString();
        const d = await create.mutateAsync({
          idempotencyKey,
          name: v.name,
          format: v.format as CompetitionFormat,
          sportKey: v.sportKey as SportKey,
          ageGroup:
            v.ageGroup.trim() ||
            (data!.teams.find((team) => team.id === v.ourTeams[0])?.ageGroup ?? ""),
          organiser: v.organiser,
          startsOn: first.slice(0, 10),
          endsOn: null,
          doubleRoundRobin: v.doubleRoundRobin,
          entries: [
            ...v.ourTeams.map((id) => ({
              name: data!.teams.find((team) => team.id === id)?.name ?? id,
              teamId: id as Id<"team">,
            })),
            ...clubsOf(v).map((name) => ({ name, teamId: null })),
          ],
          galaEvents: v.format === "gala" ? v.galaEvents : undefined,
          groups: v.format === "tournament" ? (v.groups ?? 1) : undefined,
          firstFixtureAt: first,
          intervalDays: v.intervalDays ?? 7,
          durationMin: v.durationMin!,
          venue: v.venue,
        });
        notify.success(t("console.rest.competition.created", { name: d.competition.name }), {
          description: t("console.rest.competition.createdHint", {
            count: d.competition.fixtures,
          }),
        });
        return { to: `/competition/competitions/${d.competition.id}` };
      }}
    />
  );
}
