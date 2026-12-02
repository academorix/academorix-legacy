import { EmptyState } from "@/components/platform/empty-state";
import { useT, useTn } from "@/components/i18n/i18n";
import { isNotAvailable, type PersonLinkView } from "@academorix/api";
import {
  useLookupAcademorixId,
  usePersonLinks,
  useRequestPersonLink,
  useSharedPersonRecord,
  useWithdrawPersonLink,
} from "@academorix/api/react";
import { SHARE_FIELD_LABEL, type Id } from "@academorix/domain";
import { personLinkRequestForm, type PersonLinkRequestValues } from "@academorix/forms/schemas";
import { Button, Card } from "@heroui/react";
import { CircleCheck, CircleXmark, ShieldCheck } from "@gravity-ui/icons";
import { useState } from "react";

import {
  bulkConfirm,
  errorMessage,
  Field,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type FieldValue,
  type FormField,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  useOverlayLayer,
} from "../drawer";
import { formatDate, formatDateTime } from "../format";
import { PageShell, ViewSwitcher } from "../layout";
import { notify } from "@/components/platform/notify";
import { countByState, linkStateWords } from "./global-id-links-model";
import { LinkStatusPill, LINK_PILL, useIamCan } from "./kit";
import { DetailSkeleton, ErrorNote } from "../ui";

/*
 * /people/global-id — Global ID links (Academorix ID, cross-academy). Requests this academy sent
 * (with the shared record once a family approves) and requests other academies sent about
 * our athletes (the family decides in the app — the academy only sees the status). A lookup
 * answers found / not found, nothing more; lookups are rate limited and every one is logged.
 *
 * Fixture-backed: the real registry is a platform service awaiting a data-residency decision.
 */

type Tab = "received" | "sent" | "lookups";

const fieldsLabel = (t: ReturnType<typeof useT>, fs: readonly string[]) =>
  fs.length
    ? fs
        .map((f) =>
          t.dynamic(
            `mobile.idLink.field.${f}`,
            SHARE_FIELD_LABEL[f as keyof typeof SHARE_FIELD_LABEL] ?? f,
          ),
        )
        .join(", ")
    : "—";

export function GlobalIdLinksView() {
  const t = useT();
  const tn = useTn();
  const view = useIamCan("person_links.view");
  const q = usePersonLinks();
  const [tab, setTab] = useState<Tab>("received");
  const [requesting, setRequesting] = useState(false);
  const [reading, setReading] = useState<PersonLinkView | null>(null);
  const withdraw = useWithdrawPersonLink();

  const rows = tab === "sent" ? q.data?.sent : tab === "received" ? q.data?.received : undefined;
  const resource = useResource<PersonLinkView>({
    noun: "link",
    plural: "links",
    module: "M2",
    list: { ...q, data: rows },
  });

  if (!view.can)
    return (
      <PageShell title={t("nav.item.global-ids")} variant="list">
        <EmptyState
          title={t("console.rest.facilities.noAccess")}
          why={t("console.facilities.globalIdLinks.yourRoleCanTSee")}
        />
      </PageShell>
    );

  // The person registry is switched off (the owner's data-residency decision is pending): the
  // client answers NotAvailableError without a request. Say so — no tabs, no request button.
  if (isNotAvailable(q.error))
    return (
      <PageShell title={t("nav.item.global-ids")} variant="list">
        <EmptyState
          title={t("console.facilities.globalIdLinks.academorixIdLinksArenT")}
          why={t("console.facilities.globalIdLinks.switchedOff")}
        />
      </PageShell>
    );

  const stateCounts = countByState(rows ?? []);

  const columns: ResourceColumn<PersonLinkView>[] = [
    {
      id: "person",
      header:
        tab === "received"
          ? t("console.assistant.kind.athlete")
          : t("console.finance.payroll.profiles.col.person"),
      isPrimary: true,
      value: (l) => l.personName ?? l.displayId,
      cell: (l) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">
            {l.personName ?? t("console.facilities.globalIdLinks.notShared")}
          </span>
          <span className="type-data text-muted">{l.displayId}</span>
        </span>
      ),
    },
    ...(tab === "received"
      ? [
          {
            id: "academy",
            header: t("console.commerce.refunds.col.requestedBy"),
            card: "subtitle" as const,
            value: (l: PersonLinkView) => l.requesterTenantName,
          },
        ]
      : [
          {
            id: "by",
            header: t("console.care.care.documents.sentBy"),
            card: "subtitle" as const,
            value: (l: PersonLinkView) => l.requestedByName ?? "—",
          },
        ]),
    {
      id: "asked",
      header: t("console.enrollment.registrations.askedFor"),
      card: "field",
      value: (l) => fieldsLabel(t, l.requestedFields),
    },
    {
      id: "granted",
      header: t("console.studio.home.shared"),
      card: "field",
      value: (l) => fieldsLabel(t, l.grantedFields),
    },
    {
      id: "created",
      header: t("console.commerce.kit.returnStatus.requested"),
      sortable: true,
      value: (l) => l.createdAt,
      cell: (l) => <span className="type-data">{formatDate(l.createdAt.slice(0, 10))}</span>,
    },
    {
      id: "status",
      header: t("console.goals.fact.status"),
      sortable: true,
      card: "status",
      value: (l) => t(LINK_PILL[l.status].label),
      // The state in words under the chip: whose move it is, never colour alone.
      cell: (l) => (
        <span className="grid justify-items-start gap-1">
          <LinkStatusPill status={l.status} />
          <span className="type-small text-muted">
            {t(linkStateWords(l.direction, l.status), {
              academy: l.requesterTenantName,
              fields: fieldsLabel(t, l.grantedFields),
            })}
          </span>
        </span>
      ),
    },
    {
      id: "purpose",
      header: t("console.facilities.globalIdLinks.reasonGiven"),
      defaultHidden: true,
      value: (l) => l.purpose,
    },
  ];

  const rowActions: RowAction<PersonLinkView>[] =
    tab === "sent"
      ? [
          {
            id: "open",
            label: t("console.facilities.globalIdLinks.openSharedRecord"),
            onAction: (l) => {
              if (l.canReadShared) setReading(l);
              else notify.info(t("console.facilities.globalIdLinks.nothingShared"));
            },
          },
          {
            id: "withdraw",
            label: t("console.facilities.globalIdLinks.withdrawEndLink"),
            tone: "danger" as const,
            confirm: (l: PersonLinkView) => ({
              title:
                l.status === "approved"
                  ? t("console.facilities.globalIdLinks.endThisLink")
                  : t("console.facilities.globalIdLinks.withdrawThisRequest"),
              body: t("console.facilities.globalIdLinks.familyTold"),
              confirmLabel:
                l.status === "approved"
                  ? t("console.facilities.globalIdLinks.endLink")
                  : t("console.facilities.globalIdLinks.withdraw"),
            }),
            onAction: async (l) => {
              if (!l.canWithdraw)
                return void notify.danger(t("console.facilities.globalIdLinks.cantWithdraw"));
              try {
                await withdraw.mutateAsync({ linkId: l.id });
                notify.success(t("console.facilities.globalIdLinks.done"));
              } catch (e) {
                notify.danger(t("console.facilities.globalIdLinks.couldntWithdraw"), {
                  description: errorMessage(e),
                });
              }
            },
          },
        ]
      : [];

  // Sent requests: withdraw (or end) many at once; each link's `canWithdraw` decides.
  const bulkActions: readonly BulkAction<PersonLinkView>[] =
    tab === "sent"
      ? [
          {
            id: "withdraw",
            label: t("console.facilities.globalIdLinks.withdrawEndLink"),
            tone: "danger",
            confirm: (picked) =>
              bulkConfirm(
                t,
                t("console.facilities.globalIdLinks.withdrawEndLink"),
                picked.filter((l) => l.canWithdraw).length,
                "danger",
              ),
            onAction: (picked) =>
              runBulk(t, picked, (l) => withdraw.mutateAsync({ linkId: l.id }), {
                applies: (l) => l.canWithdraw,
              }),
          },
        ]
      : [];

  return (
    <PageShell
      actions={
        q.data?.can.request ? (
          <Button variant="primary" onPress={() => setRequesting(true)}>
            {t("console.facilities.globalIdLinks.requestALink")}
          </Button>
        ) : null
      }
      description={t("console.facilities.globalIdLinks.linkAnAthleteSAcademorix")}
      title={t("nav.item.global-ids")}
      variant="list"
    >
      <Card className="mb-4 flex-row items-start gap-3 p-4">
        <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="type-small grid gap-1">
          <p className="font-semibold">
            {t("console.facilities.globalIdLinks.privacyFirstByDesign")}
          </p>
          <p className="text-muted">
            {tn("console.facilities.globalIdLinks.privacyBody", {
              medical: t("mobile.idLink.never.medical"),
              safeguarding: t("mobile.idLink.never.safeguarding").toLowerCase(),
            })}
          </p>
        </div>
      </Card>
      <div className="mb-4">
        <ViewSwitcher
          ariaLabel={t("console.facilities.globalIdLinks.links")}
          options={[
            {
              id: "received",
              label: q.data
                ? t("console.facilities.globalIdLinks.aboutOurAthletesCount", {
                    count: q.data.received.length,
                  })
                : t("console.facilities.globalIdLinks.aboutOurAthletes"),
            },
            {
              id: "sent",
              label: q.data
                ? t("console.facilities.globalIdLinks.sentCount", { count: q.data.sent.length })
                : t("console.facilities.globalIdLinks.sent"),
            },
            { id: "lookups", label: t("console.facilities.globalIdLinks.lookupLog") },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === "lookups" ? (
        <LookupLog data={q.data} />
      ) : (
        <ResourceTable
          key={tab}
          ariaLabel={
            tab === "sent"
              ? t("console.facilities.globalIdLinks.ariaSent")
              : t("console.facilities.globalIdLinks.ariaReceived")
          }
          columns={columns}
          csvFilename={`global-id-links-${tab}`}
          empty={{
            title:
              tab === "sent"
                ? t("console.facilities.globalIdLinks.noRequestsSent")
                : t("console.facilities.globalIdLinks.noRequests"),
            description:
              tab === "sent"
                ? t("console.facilities.globalIdLinks.emptySent")
                : t("console.facilities.globalIdLinks.emptyReceived"),
            pictogram: "athlete",
          }}
          filters={[
            {
              id: "status",
              label: t("console.goals.fact.status"),
              allLabel: t("console.facilities.globalIdLinks.allStatuses"),
              options: (Object.keys(LINK_PILL) as (keyof typeof LINK_PILL)[]).map((s) => ({
                id: s,
                label: `${t(LINK_PILL[s].label)} · ${stateCounts[s]}`,
              })),
              match: (l, v) => l.status === v,
            },
          ]}
          getRowId={(l) => l.id}
          initialSort={{ column: "created", direction: "descending" }}
          bulkActions={bulkActions}
          resource={resource}
          rowActions={rowActions}
          searchPlaceholder={t("console.facilities.globalIdLinks.nameIdOrAcademy")}
          onView={tab === "sent" ? (l) => l.canReadShared && setReading(l) : undefined}
        />
      )}
      <OverlaySheet
        ariaLabel={t("console.facilities.globalIdLinks.requestALink")}
        isOpen={requesting}
        size="md"
        onOpenChange={setRequesting}
      >
        {requesting ? <RequestDrawer remaining={q.data?.limit.remaining ?? 0} /> : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.facilities.globalIdLinks.sharedRecord")}
        isOpen={reading !== null}
        size="md"
        onOpenChange={(o) => !o && setReading(null)}
      >
        {reading ? <SharedDrawer link={reading} /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

function LookupLog({ data }: { data: ReturnType<typeof usePersonLinks>["data"] }) {
  const t = useT();
  if (!data) return null;
  return (
    <Card className="gap-0 p-0">
      <p className="type-small border-b border-separator px-4 py-3 text-muted">
        {t("console.facilities.globalIdLinks.lookupsLeft", {
          remaining: data.limit.remaining,
          max: data.limit.max,
        })}
      </p>
      {data.lookups.length ? (
        <ul
          aria-label={t("console.facilities.globalIdLinks.lookupLog")}
          className="divide-y divide-separator"
        >
          {data.lookups.map((e, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-2 type-small">
              {e.limited ? (
                <CircleXmark aria-hidden className="size-4 text-danger" />
              ) : e.found ? (
                <CircleCheck aria-hidden className="size-4 text-success" />
              ) : (
                <CircleXmark aria-hidden className="size-4 text-muted" />
              )}
              <span className="type-data">{e.queriedHint}</span>
              <span className="flex-1">
                {e.limited
                  ? t("console.facilities.globalIdLinks.refused")
                  : e.found
                    ? t("console.facilities.globalIdLinks.found")
                    : t("console.facilities.globalIdLinks.notFound")}
              </span>
              <span className="type-small text-muted">
                {e.byName} · {formatDateTime(e.at)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small px-4 py-6 text-muted">
          {t("console.facilities.globalIdLinks.noLookupsYet")}
        </p>
      )}
    </Card>
  );
}

// --- request -------------------------------------------------------------------------------------

const EMPTY_REQUEST: PersonLinkRequestValues = {
  personId: "",
  dateOfBirth: "",
  fields: ["name", "dateOfBirth", "sportHistory"],
  purpose: "",
};

/** Order-insensitive for the field choice: re-ticking a box isn't an edit. */
const requestKey = (v: PersonLinkRequestValues) =>
  JSON.stringify({ ...v, fields: [...v.fields].sort() });

function RequestDrawer({ remaining }: { remaining: number }) {
  const t = useT();
  const lookup = useLookupAcademorixId();
  const request = useRequestPersonLink();
  const layer = useOverlayLayer();
  const [values, setValues] = useState<PersonLinkRequestValues>(EMPTY_REQUEST);
  // Typed lookup details or a changed purpose / field choice: closing asks first.
  const isDirty = requestKey(values) !== requestKey(EMPTY_REQUEST);
  const [touched, setTouched] = useState(false);
  const [found, setFound] = useState<boolean | null>(null);
  const errors = touched ? personLinkRequestForm.validate(values) : {};

  const check = async () => {
    setTouched(true);
    if (errors.personId || errors.dateOfBirth) return;
    try {
      const r = await lookup.mutateAsync({
        personId: values.personId,
        dateOfBirth: values.dateOfBirth,
      });
      setFound(r.found);
    } catch (e) {
      notify.danger(t("console.facilities.globalIdLinks.couldntLookUp"), {
        description: errorMessage(e),
      });
    }
  };
  const send = async () => {
    setTouched(true);
    if (Object.keys(personLinkRequestForm.validate(values)).length) return;
    try {
      await request.mutateAsync({ ...values, fields: values.fields });
      notify.success(t("console.facilities.globalIdLinks.requestSent"));
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.facilities.globalIdLinks.couldntSend"), {
        description: errorMessage(e),
      });
    }
  };

  const [idField, dobField, ...rest] = personLinkRequestForm.fieldsFor();
  const render = (f: (typeof rest)[number]) => (
    <div key={f.name} className={f.wide ? "sm:col-span-2" : undefined}>
      <Field
        error={errors[f.name]}
        field={f as unknown as FormField}
        value={values[f.name as keyof PersonLinkRequestValues] as FieldValue}
        onBlur={() => undefined}
        onChange={(v) => {
          if (f.name === "personId" || f.name === "dateOfBirth") setFound(null);
          setValues((s) => ({ ...s, [f.name]: v }));
        }}
      />
    </div>
  );

  return (
    <ResourceDrawer
      primary={{
        label: t("mobile.cases.new.send"),
        onPress: () => void send(),
        isPending: request.isPending,
        isDisabled: found !== true,
      }}
      subtitle={t("console.facilities.globalIdLinks.lookupsLeftHour", { count: remaining })}
      title={t("console.facilities.globalIdLinks.requestAnAcademorixIdLink")}
    >
      {/* Lookups are rate limited: Enter never checks or sends — the buttons do. */}
      <OverlayForm
        className="grid gap-5"
        id="person-link-request"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <DrawerSection title={t("console.facilities.globalIdLinks.1FindThePerson")}>
          <div className="grid gap-3 sm:grid-cols-2">{[idField!, dobField!].map(render)}</div>
          <div className="mt-3 flex items-center gap-3">
            <Button
              isPending={lookup.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void check()}
            >
              {t("console.athletes.check.warn")}
            </Button>
            {found === true ? (
              <span className="type-small flex items-center gap-1.5 text-success" role="status">
                <CircleCheck aria-hidden className="size-4" />{" "}
                {t("console.facilities.globalIdLinks.found")}
              </span>
            ) : found === false ? (
              <span className="type-small flex items-center gap-1.5 text-muted" role="status">
                <CircleXmark aria-hidden className="size-4" />{" "}
                {t("console.facilities.globalIdLinks.noMatchForThatId")}
              </span>
            ) : null}
          </div>
        </DrawerSection>
        <DrawerSection title={t("console.facilities.globalIdLinks.2WhatYouDLike")}>
          <div className="grid gap-3 sm:grid-cols-2">{rest.map(render)}</div>
        </DrawerSection>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- shared record ---------------------------------------------------------------------------------

function SharedDrawer({ link }: { link: PersonLinkView }) {
  const t = useT();
  const rec = useSharedPersonRecord(link.id as Id<"personLink">);
  const r = rec.data;
  return (
    <ResourceDrawer
      hideCancel
      meta={<LinkStatusPill status={link.status} />}
      subtitle={t("console.facilities.globalIdLinks.sharedBy", {
        id: link.displayId,
        date: link.decidedAt ? formatDate(link.decidedAt.slice(0, 10)) : "",
      })}
      title={
        r?.name
          ? `${r.name.firstName} ${r.name.lastName}`
          : t("console.facilities.globalIdLinks.sharedRecord")
      }
    >
      {rec.isPending ? (
        <DetailSkeleton label={t("console.common.loading.ellipsis")} />
      ) : rec.isError ? (
        <ErrorNote error={rec.error} onRetry={() => void rec.refetch()} />
      ) : r ? (
        <div className="grid gap-5">
          <p className="type-small text-muted">
            {t("console.facilities.globalIdLinks.onlyChosen", { fields: fieldsLabel(t, r.fields) })}
          </p>
          <DrawerFacts
            items={[
              ...(r.name
                ? [
                    {
                      label: t("console.onb.staff.name"),
                      value: `${r.name.firstName} ${r.name.lastName}`,
                    },
                  ]
                : []),
              ...(r.dateOfBirth
                ? [
                    {
                      label: t("console.athletes.field.dateOfBirth"),
                      value: formatDate(r.dateOfBirth),
                    },
                  ]
                : []),
            ]}
          />
          {r.sportHistory ? (
            <DrawerSection title={t("mobile.idLink.field.sportHistory")}>
              <ul className="grid gap-1.5 type-small">
                {r.sportHistory.map((h, i) => (
                  <li key={i}>
                    <span className="font-semibold capitalize">{h.sportKey}</span> · {h.academyName}
                    {h.team ? ` · ${h.team}` : ""}{" "}
                    <span className="type-small text-muted">
                      {formatDate(h.from)} –{" "}
                      {h.to ? formatDate(h.to) : t("console.facilities.globalIdLinks.now")}
                    </span>
                  </li>
                ))}
              </ul>
            </DrawerSection>
          ) : null}
          {r.certificates ? (
            <DrawerSection title={t("mobile.idLink.field.certificates")}>
              {r.certificates.length ? (
                <ul className="grid gap-1.5 type-small">
                  {r.certificates.map((c, i) => (
                    <li key={i}>
                      {c.title}{" "}
                      <span className="type-small text-muted">
                        · {c.issuer} · {formatDate(c.issuedOn)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-small text-muted">{t("console.athletes.enrollments.noneYet")}</p>
              )}
            </DrawerSection>
          ) : null}
        </div>
      ) : null}
    </ResourceDrawer>
  );
}
