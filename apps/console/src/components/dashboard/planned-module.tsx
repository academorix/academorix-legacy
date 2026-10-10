import { useT } from "@/lib/i18n";
import { Card } from "@heroui/react";
import { Fragment, useMemo } from "react";

import { catalogFor } from "./catalog";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "./crud";
import { MODULES, navItemById } from "./nav";
import { Pictogram } from "./pictogram";
import { EmptyNote } from "./ui";

type Row = { id: string };

const EMPTY: readonly Row[] = [];
const noop = () => undefined;

/**
 * A module that hasn't landed yet: what it's for (from the blueprint), the records and
 * states it will manage, and its table scaffold with the real columns and an empty
 * state — no fake rows. The primary action is gated until the module's API exists.
 */
export function PlannedModulePage({ id }: { id: string }) {
  const t = useT();
  const item = navItemById(id);
  const page = catalogFor(id);
  const resource = useResource<Row>({
    noun: page?.noun ?? "record",
    plural: `${page?.noun ?? "record"}s`,
    module: item?.module ?? "M11",
    list: { data: EMPTY, isPending: false, isError: false, error: null, refetch: noop },
  });
  const columns = useMemo<ResourceColumn<Row>[]>(
    () =>
      (page?.columns ?? []).map((c, i) => ({
        id: `c${i}`,
        header: c.header,
        align: c.align,
        isPrimary: i === 0,
      })),
    [page],
  );
  // Never a blank page: a nav item without a catalogue entry still gets the scaffold.
  if (!item) return null;
  if (!page)
    return (
      <div className="space-y-6">
        <ResourcePageHeader
          description={t("console.plannedModule.notBuilt", {
            item: item.label,
            module: MODULES[item.module].name,
          })}
          module={item.module}
          status="planned"
          title={item.label}
        />
        <EmptyNote
          title={t("console.plannedModule.arrivesIn", { wave: MODULES[item.module].label })}
        >
          {t("console.plannedModule.nothingIsStoredYetUse")}
        </EmptyNote>
      </div>
    );
  const mod = MODULES[item.module];
  const wave = page.wave ?? mod.wave;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        description={page.description}
        module={item.module}
        primary={{ label: `Add ${page.noun}`, module: item.module }}
        status="planned"
        title={item.label}
      />

      <Card className="gap-0 p-0">
        <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-[inherit] bg-separator sm:grid-cols-3">
          <div className="bg-surface p-4">
            <dt className="type-label text-muted">{t("console.plannedModule.module")}</dt>
            <dd className="mt-1 flex items-center gap-2 font-semibold">
              <Pictogram className="text-muted" name={item.pictogram} size={16} />
              <span>
                <span className="tabular-nums">{mod.label}</span> · {mod.name}
              </span>
            </dd>
          </div>
          <div className="bg-surface p-4">
            <dt className="type-label text-muted">{t("console.plannedModule.buildWave")}</dt>
            <dd className="mt-1 font-semibold">{wave}</dd>
          </div>
          <div className="bg-surface p-4">
            <dt className="type-label text-muted">{t("console.plannedModule.blueprint")}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{page.section}</dd>
          </div>
        </dl>
        <div className="grid gap-6 border-t border-separator p-4 md:grid-cols-2">
          <section aria-labelledby={`${id}-records`} className="min-w-0">
            <h2 className="type-label mb-2 text-muted" id={`${id}-records`}>
              {t("console.plannedModule.keyRecords")}
            </h2>
            <ul className="flex flex-wrap gap-1.5">
              {page.records.map((r) => (
                <li
                  key={r}
                  className="rounded-sm bg-surface-secondary px-2 py-1 font-mono text-xs text-surface-secondary-foreground"
                >
                  {r}
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby={`${id}-states`} className="min-w-0">
            <h2 className="type-label mb-2 text-muted" id={`${id}-states`}>
              {t("console.plannedModule.states")}
            </h2>
            {page.states?.length ? (
              <ul className="space-y-2">
                {page.states.map((s) => (
                  <li key={s.record} className="text-sm [overflow-wrap:anywhere]">
                    <span className="font-semibold">{s.record}: </span>
                    {s.flow.map((f, i) => (
                      <Fragment key={f}>
                        {i > 0 ? (
                          <span
                            aria-label={t("console.plannedModule.then")}
                            className="px-1 text-muted"
                          >
                            →
                          </span>
                        ) : null}
                        <span className="font-mono text-xs">{f}</span>
                      </Fragment>
                    ))}
                    {s.branches?.length ? (
                      <span className="type-small block text-muted">
                        {t("console.plannedModule.also")}{" "}
                        <span className="font-mono text-xs">{s.branches.join(", ")}</span>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">
                {t("console.plannedModule.noLifecycleRecordsAreCreated")}
              </p>
            )}
          </section>
        </div>
      </Card>

      <ResourceTable<Row>
        ariaLabel={item.label}
        columns={columns}
        csvFilename={id}
        empty={{
          title: t("console.plannedModule.arrivesIn", { wave: mod.label }),
          description: t("console.plannedModule.fillsIn", {
            item: item.label,
            module: mod.name,
            wave,
          }),
          pictogram: item.pictogram,
        }}
        getRowId={(r) => r.id}
        resource={resource}
        search={false}
        selectable={false}
      />
    </div>
  );
}
