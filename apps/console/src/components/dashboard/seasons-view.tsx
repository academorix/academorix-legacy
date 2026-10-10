import { Plus } from "@gravity-ui/icons";
import { Button, Table } from "@heroui/react";
import { useNavigate } from "react-router";

import { formatDate } from "./format";
import { useSeasonList } from "./refine";
import { RegistrationChip, SeasonChip, ViewOnlyNote } from "./structure-kit";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "./ui";

/** All seasons. "New season" is the stepped focus flow at /seasons/new (routes/seasons.tsx). */
export function SeasonsView() {
  const q = useSeasonList();
  const navigate = useNavigate();
  const data = q.data;
  const active = data?.seasons.filter((s) => s.season.status === "active") ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          data?.canManage ? (
            <Button onPress={() => void navigate("/seasons/new")}>
              <Plus aria-hidden className="size-4" />
              New season
            </Button>
          ) : data ? (
            <ViewOnlyNote />
          ) : null
        }
        description={
          data ? (
            <span className="type-data">
              {data.seasons.length} seasons · active:{" "}
              {active.map((s) => `${s.season.name} (${s.organizationName})`).join(", ") || "none"}
            </span>
          ) : (
            "Seasons, registration windows and age cut-offs"
          )
        }
        help="seasons"
        title="Seasons"
      />

      <Panel
        bodyClassName="px-0 pb-0"
        description="Upcoming → Active → Closed → Archived. One active season per organization."
        title="All seasons"
      >
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !data ? (
          <div className="px-4 pb-4">
            <RowsSkeleton label="Loading seasons" rows={5} />
          </div>
        ) : (
          <Table variant="secondary">
            <Table.ScrollContainer>
              <Table.Content
                aria-label="Seasons — press a row to open it"
                className="min-w-[820px]"
              >
                <Table.Header>
                  <Table.Column isRowHeader>Season</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Dates</Table.Column>
                  <Table.Column>Registration</Table.Column>
                  <Table.Column className="text-end">Teams</Table.Column>
                  <Table.Column className="text-end">Athletes</Table.Column>
                </Table.Header>
                <Table.Body
                  renderEmptyState={() => (
                    <EmptyNote illustration="onboarding" title="No seasons yet">
                      Create the first season to open registration.
                    </EmptyNote>
                  )}
                >
                  {data.seasons.map((r) => (
                    <Table.Row
                      key={r.season.id}
                      className="cursor-pointer"
                      id={r.season.id}
                      onAction={() => void navigate(`/seasons/${r.season.id}`)}
                    >
                      <Table.Cell>
                        <span className="block font-semibold">{r.season.name}</span>
                        <span className="type-small text-muted">{r.organizationName}</span>
                      </Table.Cell>
                      <Table.Cell>
                        <SeasonChip status={r.season.status} />
                      </Table.Cell>
                      <Table.Cell className="type-data text-sm">
                        {formatDate(r.season.startsOn)} – {formatDate(r.season.endsOn)}
                      </Table.Cell>
                      <Table.Cell>
                        <span className="flex items-center gap-2">
                          <RegistrationChip state={r.registration} />
                          {r.windowCount ? (
                            <span className="type-small text-muted">
                              {r.windowCount} window{r.windowCount === 1 ? "" : "s"}
                            </span>
                          ) : null}
                        </span>
                      </Table.Cell>
                      <Table.Cell className="type-data text-end">{r.teamCount}</Table.Cell>
                      <Table.Cell className="type-data text-end">{r.athleteCount}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Panel>
    </div>
  );
}
