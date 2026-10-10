import { useT } from "@/lib/i18n";
import { isNotAvailable, type PersonLinkView } from "@academorix/api";
import {
  useLookupAcademorixId,
  usePersonLinks,
  useRequestPersonLink,
  useSharedPersonRecord,
  useWithdrawPersonLink,
} from "@academorix/api/react";
import { NEVER_SHARED_LABEL, SHARE_FIELD_LABEL, type Id } from "@academorix/domain";
import { personLinkRequestForm, type PersonLinkRequestValues } from "@academorix/forms/schemas";
import { Button, Card } from "@heroui/react";
import { CircleCheck, CircleXmark, ShieldCheck } from "@gravity-ui/icons";
import { useState } from "react";

import {
  errorMessage,
  Field,
  ResourceTable,
  useResource,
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
import { formatDate } from "../format";
import { PageShell, ViewSwitcher } from "../layout";
import { notify } from "@/components/platform/notify";
import { EmptyNote } from "../ui";
import { LinkStatusPill, LINK_PILL, useIamCan } from "./kit";

/*
 * /people/links — Global ID links (Academorix ID, cross-academy). Requests this academy sent
 * (with the shared record once a family approves) and requests other academies sent about
 * our athletes (the family decides in the app — the academy only sees the status). A lookup
 * answers found / not found, nothing more; lookups are rate limited and every one is logged.
 *
 * Fixture-backed: the real registry is a platform service awaiting a data-residency decision.
 */

type Tab = "received" | "sent" | "lookups";

const fieldsLabel = (fs: readonly string[]) =>
  fs.length
    ? fs.map((f) => SHARE_FIELD_LABEL[f as keyof typeof SHARE_FIELD_LABEL] ?? f).join(", ")
    : "—";

export function GlobalIdLinksView() {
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
      <PageShell title="Global ID links" variant="list">
        <EmptyNote title="No access">Your role can't see Academorix ID links.</EmptyNote>
      </PageShell>
    );

  // The person registry is switched off (the owner's data-residency decision is pending): the
  // client answers NotAvailableError without a request. Say so — no tabs, no request button.
  if (isNotAvailable(q.error))
    return (
      <PageShell title="Global ID links" variant="list">
        <EmptyNote title="Academorix ID links aren't available yet">
          Linking athletes across academies isn&apos;t switched on yet. Nothing is looked up or
          shared.
        </EmptyNote>
      </PageShell>
    );

  const columns: ResourceColumn<PersonLinkView>[] = [
    {
      id: "person",
      header: tab === "received" ? "Athlete" : "Person",
      isPrimary: true,
      value: (l) => l.personName ?? l.displayId,
      cell: (l) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{l.personName ?? "Not shared"}</span>
          <span className="type-data text-muted">{l.displayId}</span>
        </span>
      ),
    },
    ...(tab === "received"
      ? [
          {
            id: "academy",
            header: "Requested by",
            card: "subtitle" as const,
            value: (l: PersonLinkView) => l.requesterTenantName,
          },
        ]
      : [
          {
            id: "by",
            header: "Sent by",
            card: "subtitle" as const,
            value: (l: PersonLinkView) => l.requestedByName ?? "—",
          },
        ]),
    {
      id: "asked",
      header: "Asked for",
      card: "field",
      value: (l) => fieldsLabel(l.requestedFields),
    },
    { id: "granted", header: "Shared", card: "field", value: (l) => fieldsLabel(l.grantedFields) },
    {
      id: "created",
      header: "Requested",
      sortable: true,
      value: (l) => l.createdAt,
      cell: (l) => <span className="type-data">{formatDate(l.createdAt.slice(0, 10))}</span>,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      card: "status",
      value: (l) => LINK_PILL[l.status].label,
      cell: (l) => <LinkStatusPill status={l.status} />,
    },
    { id: "purpose", header: "Reason given", defaultHidden: true, value: (l) => l.purpose },
  ];

  const rowActions: RowAction<PersonLinkView>[] =
    tab === "sent"
      ? [
          {
            id: "open",
            label: "Open shared record",
            onAction: (l) => {
              if (l.canReadShared) setReading(l);
              else notify.info("Nothing is shared on this link");
            },
          },
          {
            id: "withdraw",
            label: "Withdraw / end link",
            tone: "danger" as const,
            confirm: (l: PersonLinkView) => ({
              title: l.status === "approved" ? "End this link?" : "Withdraw this request?",
              body: "The family is told, and nothing more is shared.",
              confirmLabel: l.status === "approved" ? "End link" : "Withdraw",
            }),
            onAction: async (l) => {
              if (!l.canWithdraw) return void notify.danger("This link can't be withdrawn");
              try {
                await withdraw.mutateAsync({ linkId: l.id });
                notify.success("Done");
              } catch (e) {
                notify.danger("Couldn't withdraw", { description: errorMessage(e) });
              }
            },
          },
        ]
      : [];

  return (
    <PageShell
      actions={
        q.data?.can.request ? (
          <Button variant="primary" onPress={() => setRequesting(true)}>
            Request a link
          </Button>
        ) : null
      }
      description="Link an athlete's Academorix ID across academies — the family decides what is shared."
      title="Global ID links"
      variant="list"
    >
      <Card className="mb-4 flex-row items-start gap-3 p-4">
        <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="type-small grid gap-1">
          <p className="font-semibold">Privacy-first by design</p>
          <p className="text-muted">
            A lookup answers only “found” or “not found”, and only when the ID and date of birth
            both match. The guardian — or the athlete, if an adult — approves in the app and chooses
            what to share. {NEVER_SHARED_LABEL.medical} and{" "}
            {NEVER_SHARED_LABEL.safeguarding.toLowerCase()} are never shared. Either side can end a
            link at any time; every lookup and share is audited.
          </p>
        </div>
      </Card>
      <div className="mb-4">
        <ViewSwitcher
          ariaLabel="Links"
          options={[
            {
              id: "received",
              label: `About our athletes${q.data ? ` (${q.data.received.length})` : ""}`,
            },
            { id: "sent", label: `Sent${q.data ? ` (${q.data.sent.length})` : ""}` },
            { id: "lookups", label: "Lookup log" },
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
          ariaLabel={tab === "sent" ? "Link requests sent" : "Link requests about our athletes"}
          columns={columns}
          csvFilename={`global-id-links-${tab}`}
          empty={{
            title: tab === "sent" ? "No requests sent" : "No requests",
            description:
              tab === "sent"
                ? "Ask a family for an athlete's Academorix ID and date of birth, then request a link."
                : "When another academy asks to link one of your athletes, it shows here.",
            pictogram: "athlete",
          }}
          filters={[
            {
              id: "status",
              label: "Status",
              allLabel: "All statuses",
              options: (Object.keys(LINK_PILL) as (keyof typeof LINK_PILL)[]).map((s) => ({
                id: s,
                label: LINK_PILL[s].label,
              })),
              match: (l, v) => l.status === v,
            },
          ]}
          getRowId={(l) => l.id}
          initialSort={{ column: "created", direction: "descending" }}
          resource={resource}
          rowActions={rowActions}
          searchPlaceholder="Name, ID or academy"
          onView={tab === "sent" ? (l) => l.canReadShared && setReading(l) : undefined}
        />
      )}
      <OverlaySheet
        ariaLabel="Request a link"
        isOpen={requesting}
        size="md"
        onOpenChange={setRequesting}
      >
        {requesting ? <RequestDrawer remaining={q.data?.limit.remaining ?? 0} /> : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel="Shared record"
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
  if (!data) return null;
  return (
    <Card className="gap-0 p-0">
      <p className="type-small border-b border-separator px-4 py-3 text-muted">
        {data.limit.remaining} of {data.limit.max} lookups left for you this hour. Only the last
        four characters of each ID are kept.
      </p>
      {data.lookups.length ? (
        <ul aria-label="Lookup log" className="divide-y divide-separator">
          {data.lookups.map((e, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-2 text-sm">
              {e.limited ? (
                <CircleXmark aria-hidden className="size-4 text-danger" />
              ) : e.found ? (
                <CircleCheck aria-hidden className="size-4 text-success" />
              ) : (
                <CircleXmark aria-hidden className="size-4 text-muted" />
              )}
              <span className="type-data">{e.queriedHint}</span>
              <span className="flex-1">
                {e.limited ? "Refused — rate limit" : e.found ? "Found" : "Not found"}
              </span>
              <span className="type-small text-muted">
                {e.byName} ·{" "}
                {new Date(e.at).toLocaleString("en-GB", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small px-4 py-6 text-muted">No lookups yet.</p>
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
      notify.danger("Couldn't look up", { description: errorMessage(e) });
    }
  };
  const send = async () => {
    setTouched(true);
    if (Object.keys(personLinkRequestForm.validate(values)).length) return;
    try {
      await request.mutateAsync({ ...values, fields: values.fields });
      notify.success("Request sent — the family decides in the app");
      layer.forceClose();
    } catch (e) {
      notify.danger("Couldn't send", { description: errorMessage(e) });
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
        label: "Send request",
        onPress: () => void send(),
        isPending: request.isPending,
        isDisabled: found !== true,
      }}
      subtitle={`${remaining} lookup${remaining === 1 ? "" : "s"} left this hour`}
      title="Request an Academorix ID link"
    >
      {/* Lookups are rate limited: Enter never checks or sends — the buttons do. */}
      <OverlayForm
        className="grid gap-5"
        id="person-link-request"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <DrawerSection title="1 · Find the person">
          <div className="grid gap-3 sm:grid-cols-2">{[idField!, dobField!].map(render)}</div>
          <div className="mt-3 flex items-center gap-3">
            <Button
              isPending={lookup.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void check()}
            >
              Check
            </Button>
            {found === true ? (
              <span className="type-small flex items-center gap-1.5 text-success" role="status">
                <CircleCheck aria-hidden className="size-4" /> Found
              </span>
            ) : found === false ? (
              <span className="type-small flex items-center gap-1.5 text-muted" role="status">
                <CircleXmark aria-hidden className="size-4" /> No match for that ID and date of
                birth
              </span>
            ) : null}
          </div>
        </DrawerSection>
        <DrawerSection title="2 · What you'd like to see, and why">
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
      subtitle={`Academorix ID ${link.displayId} · shared by the family ${link.decidedAt ? formatDate(link.decidedAt.slice(0, 10)) : ""}`}
      title={r?.name ? `${r.name.firstName} ${r.name.lastName}` : "Shared record"}
    >
      {rec.isPending ? (
        <p className="type-small text-muted">{t("console.common.loading.ellipsis")}</p>
      ) : rec.isError ? (
        <p className="type-small text-danger">{errorMessage(rec.error)}</p>
      ) : r ? (
        <div className="grid gap-5">
          <p className="type-small text-muted">
            Only what the family chose is shown: {fieldsLabel(r.fields)}. This view is audited.
          </p>
          <DrawerFacts
            items={[
              ...(r.name
                ? [{ label: "Name", value: `${r.name.firstName} ${r.name.lastName}` }]
                : []),
              ...(r.dateOfBirth
                ? [{ label: "Date of birth", value: formatDate(r.dateOfBirth) }]
                : []),
            ]}
          />
          {r.sportHistory ? (
            <DrawerSection title="Sport history">
              <ul className="grid gap-1.5 text-sm">
                {r.sportHistory.map((h, i) => (
                  <li key={i}>
                    <span className="font-semibold capitalize">{h.sportKey}</span> · {h.academyName}
                    {h.team ? ` · ${h.team}` : ""}{" "}
                    <span className="type-small text-muted">
                      {formatDate(h.from)} – {h.to ? formatDate(h.to) : "now"}
                    </span>
                  </li>
                ))}
              </ul>
            </DrawerSection>
          ) : null}
          {r.certificates ? (
            <DrawerSection title="Certificates & awards">
              {r.certificates.length ? (
                <ul className="grid gap-1.5 text-sm">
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
                <p className="type-small text-muted">None yet.</p>
              )}
            </DrawerSection>
          ) : null}
        </div>
      ) : null}
    </ResourceDrawer>
  );
}
