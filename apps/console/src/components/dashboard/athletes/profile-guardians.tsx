import type { AdminAthleteDetail, GuardianView } from "@academorix/api";
import {
  useRemoveGuardianLink,
  useSetConsents,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import {
  channelLabel,
  CONSENT_KINDS,
  fullName,
  type ConsentKind,
  type Id,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleXmark,
  Envelope,
  Handset,
  Pencil,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Chip, Switch } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { useMemo, useState } from "react";

import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { formatDate } from "../format";
import { NoteDialog, type NoteDialogSpec } from "./note-dialog";
import { TabHeader } from "./profile-kit";
import {
  CONSENT_LABEL,
  guardianFormFlow,
  RELATIONSHIP_LABEL,
  useExistingGuardians,
  type GuardianEntry,
} from "./register-flow";

/*
 * Profile tabs: Guardians (contact order, payer, pick-up, custody, preferences — add,
 * edit, make primary, remove) and Consents (the effective consent per kind + each
 * guardian's latest decision; staff record a decision on a named guardian's behalf).
 * Every write is gated by the server's `can` on the detail read.
 */

const name = (g: GuardianView) => fullName(g.user);

function toEntry(g: GuardianView): GuardianEntry {
  return {
    key: g.userId,
    userId: g.userId,
    existingName: name(g),
    firstName: g.user.firstName,
    lastName: g.user.lastName,
    email: g.user.email,
    phone: g.user.phone ?? "",
    relationship: g.relationship,
    isPrimary: g.isPrimary,
    canPickUp: g.canPickUp,
    custodyNote: g.custodyNote ?? "",
    consents: { ...g.consents },
    channels: [...g.communication.channels],
    language: g.communication.language,
  };
}

export function GuardiansTab({ detail }: { detail: AdminAthleteDetail }) {
  const stack = useStackedOverlay();
  const existing = useExistingGuardians();
  const upsert = useUpsertGuardianLink();
  const remove = useRemoveGuardianLink();
  const [editing, setEditing] = useState<{ entry: GuardianEntry | null; session: number }>({
    entry: null,
    session: 0,
  });
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const can = detail.can.manageGuardians;
  const athleteId = detail.athlete.id;
  const linked = new Set(detail.guardians.map((g) => g.userId as string));

  const open = (entry: GuardianEntry | null) => {
    setEditing((e) => ({ entry, session: e.session + 1 }));
    stack.setIsOpen("profile-guardian", true);
  };

  const makePrimary = (g: GuardianView) =>
    upsert
      .mutateAsync({
        athleteId,
        guardian: { userId: g.userId },
        relationship: g.relationship,
        isPrimary: true,
      })
      .then(() => notify.success(`${name(g)} is now the primary contact`))
      .catch((e: unknown) => notify.danger(errorSentence(e)));

  return (
    <div className="space-y-4">
      <TabHeader
        action={
          can ? (
            <Button variant="primary" onPress={() => open(null)}>
              <Plus aria-hidden className="size-4" />
              Add guardian
            </Button>
          ) : null
        }
        title="Guardians"
      >
        Contact order — the primary guardian is called first.
      </TabHeader>
      {detail.guardians.length === 0 ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-3 text-muted">
          No guardians linked.
        </p>
      ) : (
        <ol className="space-y-3">
          {detail.guardians.map((g) => (
            <li key={g.userId} className="rounded-lg border border-separator p-4">
              <div className="flex flex-wrap items-start gap-3">
                <span
                  aria-label={`Contact ${g.order}`}
                  className="type-data inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-sm"
                >
                  {g.order}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {name(g)}
                    <span className="type-small font-normal text-muted">
                      {RELATIONSHIP_LABEL[g.relationship]}
                    </span>
                    {g.isPrimary ? (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>Primary</Chip.Label>
                      </Chip>
                    ) : null}
                    {g.isPayer ? (
                      <Chip size="sm" variant="soft">
                        <Chip.Label>Pays membership</Chip.Label>
                      </Chip>
                    ) : null}
                  </p>
                  <p className="type-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
                    <a
                      className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                      href={`mailto:${g.user.email}`}
                    >
                      <Envelope aria-hidden className="size-3.5" />
                      {g.user.email}
                    </a>
                    {g.user.phone ? (
                      <a
                        className="type-data inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                        href={`tel:${g.user.phone}`}
                      >
                        <Handset aria-hidden className="size-3.5" />
                        {g.user.phone}
                      </a>
                    ) : null}
                  </p>
                  <p className="type-small text-muted">
                    {g.canPickUp ? "May collect from sessions" : "May not collect from sessions"} ·{" "}
                    {g.communication.channels.map(channelLabel).join(", ")} ·{" "}
                    {g.communication.language === "ar" ? "Arabic" : "English"}
                  </p>
                  {g.custodyNote ? (
                    <p className="type-small rounded-md bg-warning-soft px-2 py-1 text-warning-soft-foreground">
                      Custody: {g.custodyNote}
                    </p>
                  ) : null}
                </div>
                {can ? (
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {!g.isPrimary ? (
                      <Button size="sm" variant="ghost" onPress={() => void makePrimary(g)}>
                        Make primary
                      </Button>
                    ) : null}
                    <Button
                      isIconOnly
                      aria-label={`Edit ${name(g)}`}
                      size="sm"
                      variant="ghost"
                      onPress={() => open(toEntry(g))}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={`Remove ${name(g)}`}
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        setConfirm({
                          title: `Remove ${name(g)}?`,
                          body: "They lose access to this athlete in the family app. Their account stays.",
                          confirmLabel: "Remove guardian",
                          tone: "danger",
                          run: () => remove.mutateAsync({ athleteId, userId: g.userId }),
                        })
                      }
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      {can ? (
        <CreateFlow
          key={editing.session}
          data={{
            initial: editing.entry,
            // Editing keeps the same person; adding offers accounts not yet linked.
            existing: editing.entry
              ? [{ id: editing.entry.userId!, label: editing.entry.existingName ?? "" }]
              : existing.filter((x) => !linked.has(x.id)),
            takenEmails: editing.entry
              ? []
              : detail.guardians.map((g) => g.user.email.toLowerCase()),
            isFirst: detail.guardians.length === 0,
          }}
          flow={{
            ...guardianFormFlow,
            title: editing.entry
              ? `Edit ${editing.entry.existingName ?? "guardian"}`
              : "Add guardian",
            submitLabel: editing.entry ? "Save guardian" : "Link guardian",
          }}
          mode={{ kind: "stacked", id: "profile-guardian" }}
          onSubmit={async (v) => {
            const isExisting = v.mode === "existing";
            await upsert.mutateAsync({
              athleteId,
              guardian: isExisting
                ? { userId: v.userId as Id<"user"> }
                : {
                    firstName: v.firstName.trim(),
                    lastName: v.lastName.trim(),
                    email: v.email.trim(),
                    phone: v.phone.trim() || null,
                  },
              relationship: (v.relationship ?? "guardian") as GuardianView["relationship"],
              isPrimary: v.isPrimary,
              canPickUp: v.canPickUp,
              custodyNote: v.custodyNote.trim() || null,
              communication: {
                channels: v.channels as GuardianView["communication"]["channels"],
                language: v.language === "ar" ? "ar" : "en",
              },
              consents: {
                photo: v.consentPhoto,
                medical: v.consentMedical,
                transport: v.consentTransport,
              },
            });
            notify.success(editing.entry ? "Guardian updated" : "Guardian linked");
          }}
        />
      ) : null}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

// --- consents -------------------------------------------------------------------------------

function Granted({ on }: { on: boolean }) {
  return on ? (
    <span className="inline-flex items-center gap-1 text-sm font-medium text-success">
      <CircleCheck aria-hidden className="size-4" />
      Given
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-sm font-medium text-muted">
      <CircleXmark aria-hidden className="size-4" />
      Not given
    </span>
  );
}

const when = (at: string | null) => (at ? formatDate(at.slice(0, 10)) : null);

export function ConsentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const setConsents = useSetConsents();
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const can = detail.can.manageGuardians;

  const history = useMemo(
    () =>
      detail.guardians
        .flatMap((g) =>
          CONSENT_KINDS.map((k) => ({
            key: `${g.userId}-${k}`,
            guardian: name(g),
            kind: k,
            granted: g.consents[k],
            at: g.consentLog[k].at,
            byGuardian: g.consentLog[k].by === g.userId,
          })),
        )
        .filter((h) => h.at)
        .sort((a, b) => (a.at! < b.at! ? 1 : -1)),
    [detail.guardians],
  );

  const record = (g: GuardianView, kind: ConsentKind, on: boolean) =>
    setConfirm({
      title: `${on ? "Record consent" : "Withdraw consent"} for ${name(g)}?`,
      body: `${CONSENT_LABEL[kind]} — recorded as ${name(g)}'s decision, by you, now. The athlete's effective consent is the latest decision from any guardian.`,
      confirmLabel: on ? "Record consent" : "Withdraw consent",
      tone: on ? "default" : "danger",
      run: async () => {
        await setConsents.mutateAsync({
          athleteId: detail.athlete.id,
          consents: { [kind]: on },
          guardianUserId: g.userId,
        });
        notify.success("Consent recorded");
      },
    });

  return (
    <div className="space-y-5">
      <TabHeader title="Effective consent">
        The latest decision from any guardian applies.
      </TabHeader>
      <ul className="divide-y divide-separator rounded-lg border border-separator">
        {CONSENT_KINDS.map((k) => {
          const c = detail.consents[k];
          return (
            <li key={k} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{CONSENT_LABEL[k]}</p>
                <p className="type-small text-muted">
                  {c.byName
                    ? `${c.byName}${c.at ? ` · ${when(c.at)}` : ""}`
                    : "No decision recorded"}
                </p>
              </div>
              <Granted on={c.granted} />
            </li>
          );
        })}
      </ul>

      <TabHeader title="By guardian">
        {can
          ? "Record a decision a guardian gave you in person or by phone."
          : "Guardians change these in the family app."}
      </TabHeader>
      {detail.guardians.length === 0 ? (
        <p className="type-small text-muted">No guardians linked.</p>
      ) : (
        <div className="space-y-3">
          {detail.guardians.map((g) => (
            <section
              key={g.userId}
              aria-label={name(g)}
              className="rounded-lg border border-separator p-4"
            >
              <h4 className="font-semibold">{name(g)}</h4>
              <ul className="mt-2 space-y-2">
                {CONSENT_KINDS.map((k) => (
                  <li key={k} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">
                      {CONSENT_LABEL[k]}
                      <span className="type-small block text-muted">
                        {g.consentLog[k].at
                          ? `${when(g.consentLog[k].at)} · ${g.consentLog[k].by === g.userId ? "by the guardian" : "recorded by staff"}`
                          : "Never recorded"}
                      </span>
                    </span>
                    {can ? (
                      <Switch
                        aria-label={`${CONSENT_LABEL[k]} — ${name(g)}`}
                        isSelected={g.consents[k]}
                        onChange={(on) => record(g, k, on)}
                      >
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                      </Switch>
                    ) : (
                      <Granted on={g.consents[k]} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <TabHeader title="History">Latest decision per guardian, newest first.</TabHeader>
      {history.length ? (
        <ol className="space-y-2">
          {history.map((h) => (
            <li key={h.key} className="type-small flex flex-wrap gap-x-2">
              <span className="type-data text-muted">{when(h.at)}</span>
              <span>
                {h.guardian} {h.granted ? "gave" : "withdrew"} {CONSENT_LABEL[h.kind].toLowerCase()}
                {h.byGuardian ? "" : " (recorded by staff)"}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="type-small text-muted">No decisions recorded yet.</p>
      )}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
