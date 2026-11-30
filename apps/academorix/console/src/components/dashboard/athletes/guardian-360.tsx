import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { useActionRunner, type ActionDef } from "@/components/platform/actions";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { RecordBrief } from "@/components/platform/records/record-brief";
import { DisplayId } from "@/components/platform/records/display-id";
import type { AdminAthleteDetail, GuardianView } from "@academorix/api";
import {
  useAdminInvoices,
  useReactivateGuardianLink,
  useRemoveGuardianLink,
  useSuspendGuardianLink,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import { channelLabel, CONSENT_KINDS, fullName, type Id } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import {
  CircleCheck,
  CircleXmark,
  Envelope,
  Fingerprint,
  Handset,
  Pencil,
  TrashBin,
} from "@gravity-ui/icons";
import { Chip, Tabs } from "@heroui/react";
import { createElement, useMemo, useState } from "react";
import { Link } from "react-router";

import { notify } from "@/components/platform/notify";
import { LifecycleChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { DrawerFacts, DrawerSection, useOverlayLayer, useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { Person360 } from "../people/person-360";
import { VerifiedChip } from "../people/verified-chip";
import { useRequestVerificationAction } from "../people/verification";
import { InvoiceKpis, InvoiceRows } from "./billing-panel";
import { GuardianDocuments } from "./guardian-documents";
import { NoteDialog, type NoteDialogSpec } from "./note-dialog";
import { recordMenu } from "./record-menu";
import { guardianBrief } from "./record-model";
import {
  CONSENT_LABEL,
  guardianFormFlow,
  RELATIONSHIP_LABEL,
  type GuardianEntry,
} from "./register-flow";

/*
 * Guardian 360 (spec 056 §13): the guardian opens as its own drawer stacked over the athlete
 * (or over the household in Families), on the People 360 shell. "Edit" stacks one more layer
 * over it, so Cancel there returns to this drawer, and closing this one returns to the athlete.
 * Badges name the relationship (Mother, Father, Primary guardian …) — never "Guardian 1".
 *
 * Tabs: Overview · Finance · Documents · Activity (12.28). The guardian's record is their user
 * id, numbered GRD-… (`DisplayId`, `/r/GRD-…`). A coach's console shows Overview only — as the
 * athlete hides Activity from a coach; what each tab reads is still the server's call.
 */

export const GUARDIAN_STACK_ID = "profile-guardian-360";
const EDIT_STACK_ID = "guardian-edit";

export const guardianName = (g: GuardianView) => fullName(g.user);

export function toGuardianEntry(g: GuardianView): GuardianEntry {
  return {
    key: g.userId,
    userId: g.userId,
    existingName: guardianName(g),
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

/** The relationship + role badges for a guardian: one vocabulary in the list and the drawer. */
export function GuardianBadges({ guardian: g }: { guardian: GuardianView }) {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>{t(RELATIONSHIP_LABEL[g.relationship])}</Chip.Label>
      </Chip>
      {g.isPrimary ? (
        <Chip color="success" size="sm" variant="soft">
          <CircleCheck aria-hidden className="size-3" />
          <Chip.Label>{t("console.athletes.guardian.primaryGuardian")}</Chip.Label>
        </Chip>
      ) : null}
      {g.isPayer ? (
        <Chip size="sm" variant="soft">
          <Chip.Label>{t("console.athletes.guardians.paysMembership")}</Chip.Label>
        </Chip>
      ) : null}
      {g.linkStatus === "suspended" ? <LifecycleChip status="suspended" /> : null}
      <VerifiedChip userId={g.userId} />
    </span>
  );
}

function GuardianFinance({ guardian: g }: { guardian: GuardianView }) {
  const t = useT();
  const all = useAdminInvoices();
  const mine = useMemo(
    () => (all.data ?? []).filter((i) => i.payerUserId === g.userId),
    [all.data, g.userId],
  );
  return (
    <div className="space-y-4">
      <DrawerSection
        action={
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to={`/finance/invoices?payer=${encodeURIComponent(g.userId)}`}
          >
            {t("console.athletes.families.allInvoices")}
          </Link>
        }
        title={t("console.athletes.profile.billing.invoices")}
      >
        <PageState
          error={all.error}
          isPending={!all.data}
          label={t("console.athletes.profile.billing.loading")}
          onRetry={() => void all.refetch()}
          rows={3}
        >
          {mine.length === 0 ? (
            <EmptyState illustration="payment" title={t("console.people360.guardian.noInvoices")} />
          ) : (
            <div className="space-y-4">
              <InvoiceKpis invoices={mine} />
              <InvoiceRows invoices={mine.slice(0, 5)} />
            </div>
          )}
        </PageState>
      </DrawerSection>
    </div>
  );
}

function GuardianOverview({
  brief,
  detail,
  guardian: g,
}: {
  brief: ReturnType<typeof guardianBrief>;
  detail: AdminAthleteDetail;
  guardian: GuardianView;
}) {
  const t = useT();
  return (
    <div className="space-y-6">
      <RecordBrief
        brief={brief}
        label={t("console.record.brief.about", { name: g.user.firstName })}
      />
      <DrawerFacts
        items={[
          {
            label: t("console.athletes.guardian.email"),
            value: (
              <a
                className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                href={`mailto:${g.user.email}`}
              >
                <Envelope aria-hidden className="size-3.5" />
                {g.user.email}
              </a>
            ),
          },
          {
            label: t("console.athletes.guardian.phone"),
            value: g.user.phone ? (
              <a
                className="type-data inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                dir="ltr"
                href={`tel:${g.user.phone}`}
              >
                <Handset aria-hidden className="size-3.5" />
                {g.user.phone}
              </a>
            ) : (
              "—"
            ),
          },
          {
            label: t("console.athletes.guardian.contactBy"),
            value: g.communication.channels.map(channelLabel).join(", "),
          },
          {
            label: t("console.athletes.guardian.language"),
            value: t(
              g.communication.language === "ar"
                ? "console.athletes.language.ar"
                : "console.athletes.language.en",
            ),
          },
          {
            label: t("console.athletes.guardian.canPickUp"),
            value: g.canPickUp
              ? t("console.athletes.guardians.mayCollect")
              : t("console.athletes.guardians.mayNotCollect"),
          },
          {
            label: t("console.athletes.profile.athlete"),
            value: fullName(detail.athlete),
          },
          ...(g.custodyNote
            ? [
                {
                  label: t("console.athletes.guardian.custodyNote"),
                  value: g.custodyNote,
                  wide: true,
                },
              ]
            : []),
        ]}
      />
      <DrawerSection title={t("console.athletes.profile.tab.consents")}>
        <ul className="divide-y divide-separator rounded-surface border border-separator">
          {CONSENT_KINDS.map((k) => (
            <li key={k} className="flex items-center justify-between gap-2 px-4 py-2.5 type-small">
              <span>{t(CONSENT_LABEL[k])}</span>
              {g.consents[k] ? (
                <span className="inline-flex items-center gap-1 font-medium text-success">
                  <CircleCheck aria-hidden className="size-4" />
                  {t("console.athletes.consents.given")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-muted">
                  <CircleXmark aria-hidden className="size-4" />
                  {t("console.athletes.consents.notGiven")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </DrawerSection>
    </div>
  );
}

/** The drawer body. Mount it inside a `StackedDrawer id={GUARDIAN_STACK_ID}`. */
export function GuardianProfile({
  detail,
  guardian: g,
  coach,
}: {
  detail: AdminAthleteDetail;
  guardian: GuardianView;
  coach: boolean;
}) {
  const t = useT();
  const { tenant } = useTenant();
  const layer = useOverlayLayer();
  const stack = useStackedOverlay();
  const upsert = useUpsertGuardianLink();
  const remove = useRemoveGuardianLink();
  const suspend = useSuspendGuardianLink();
  const reactivate = useReactivateGuardianLink();
  const verify = useRequestVerificationAction(g.userId, "guardian_step_up");
  const [tab, setTab] = useState("overview");
  const [session, setSession] = useState(0);
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const runner = useActionRunner();
  const formFlow = useMemo(() => guardianFormFlow(t), [t]);
  const can = detail.can.manageGuardians;
  const name = guardianName(g);
  const athleteId = detail.athlete.id;

  const edit = () => {
    setSession((s) => s + 1);
    stack.setIsOpen(EDIT_STACK_ID, true);
  };
  const noteFor = (action: "suspend" | "reactivate"): NoteDialogSpec => {
    const suspending = action === "suspend";
    return {
      title: t(
        suspending
          ? "console.athletes.guardians.suspendTitle"
          : "console.athletes.guardians.reactivateTitle",
        { name },
      ),
      body: t(
        suspending
          ? "console.athletes.guardians.suspendBody"
          : "console.athletes.guardians.reactivateBody",
      ),
      confirmLabel: t(
        suspending ? "console.athletes.guardians.suspend" : "console.athletes.guardians.reactivate",
      ),
      tone: suspending ? "danger" : "default",
      note: {
        label: t("console.athletes.guardians.linkReason"),
        required: false,
        description: t("console.athletes.guardians.linkReasonHint"),
      },
      run: async (reason) => {
        const input = { athleteId, userId: g.userId, ...(reason ? { reason } : {}) };
        if (suspending) await suspend.mutateAsync(input);
        else await reactivate.mutateAsync(input);
        notify.success(
          t(
            suspending
              ? "console.athletes.guardians.suspended"
              : "console.athletes.guardians.reactivated",
            { name },
          ),
        );
      },
    };
  };
  // The guardian's actions (platform/actions, spot `record`); the server still decides each write.
  const icon = (I: typeof Pencil) => createElement(I, { "aria-hidden": true, className: "size-4" });
  const guardianDefs: ActionDef<GuardianView>[] = [
    {
      id: "edit",
      label: t("console.athletes.guardian.edit"),
      icon: icon(Pencil),
      needs: "one",
      spots: ["record"],
      cost: "free",
      collects: true,
      allowed: can,
      run: () => edit(),
    },
    {
      id: "primary",
      label: t("console.athletes.guardians.makePrimary"),
      icon: icon(CircleCheck),
      needs: "one",
      spots: ["record"],
      cost: "reversible",
      allowed: can,
      appliesTo: (x) => !x.isPrimary,
      subject: () => name,
      run: () =>
        upsert
          .mutateAsync({
            athleteId,
            guardian: { userId: g.userId },
            relationship: g.relationship,
            isPrimary: true,
          })
          .then(() => notify.success(t("console.athletes.guardians.nowPrimary", { name }))),
    },
    {
      id: "verify",
      label: verify.label,
      icon: icon(Fingerprint),
      needs: "one",
      spots: ["record"],
      cost: "free",
      collects: true,
      allowed: can && verify.show,
      run: () => verify.run(name),
    },
    {
      id: "suspend",
      label: t("console.athletes.guardians.suspend"),
      icon: icon(CircleXmark),
      needs: "one",
      spots: ["record"],
      // The reason dialog is the confirmation; the link comes back with Reactivate.
      cost: "reversible",
      collects: true,
      tone: "danger",
      allowed: can,
      appliesTo: (x) => x.linkStatus === "active",
      run: () => setConfirm(noteFor("suspend")),
    },
    {
      id: "reactivate",
      label: t("console.athletes.guardians.reactivate"),
      icon: icon(CircleCheck),
      needs: "one",
      spots: ["record"],
      cost: "reversible",
      collects: true,
      allowed: can,
      appliesTo: (x) => x.linkStatus === "suspended",
      run: () => setConfirm(noteFor("reactivate")),
    },
    {
      id: "remove",
      label: t("console.athletes.guardians.remove"),
      icon: icon(TrashBin),
      needs: "one",
      spots: ["record"],
      // The dialog below names the link being removed; the link can be added again.
      cost: "reversible",
      collects: true,
      tone: "danger",
      allowed: can,
      run: () =>
        setConfirm({
          title: t("console.athletes.guardians.removeTitle", { name }),
          body: t("console.athletes.guardians.removeBody"),
          confirmLabel: t("console.athletes.guardians.remove"),
          tone: "danger",
          run: async () => {
            await remove.mutateAsync({ athleteId, userId: g.userId });
            layer.forceClose();
          },
        }),
    },
  ];
  const menu = recordMenu({
    defs: guardianDefs,
    label: t("console.people360.actions", { name }),
    record: g,
    runner,
  });
  const brief = guardianBrief({
    name: g.user.firstName,
    linkStatus: g.linkStatus,
    consentsNotGiven: CONSENT_KINDS.filter((k) => !g.consents[k]).length,
    hasPhone: Boolean(g.user.phone),
    isPayer: g.isPayer,
  });

  const tabs = [
    { id: "overview", label: t("console.athletes.profile.tab.overview") },
    ...(coach
      ? []
      : [
          { id: "finance", label: t("console.people360.guardian.finance") },
          { id: "documents", label: t("console.athletes.profile.tab.documents") },
          // Activity (spec 056 §14): staff comments on the guardian; history of their links.
          { id: "activity", label: t("console.activity.title") },
        ]),
  ];

  return (
    <>
      <Person360
        recordMenu={menu}
        cancelLabel={t("console.athletes.common.close")}
        chips={
          <>
            <DisplayId publicId={g.userId} />
            <GuardianBadges guardian={g} />
          </>
        }
        facts={g.user.email}
        avatarRole="guardian"
        avatarSeed={g.userId}
        name={name}
        organization={tenant?.name}
        primary={
          can
            ? {
                label: t("console.athletes.guardian.edit"),
                icon: <Pencil aria-hidden className="size-4" />,
                onPress: edit,
              }
            : undefined
        }
        publicId={g.userId}
        role={t("console.people360.role.guardian")}
        tab={tab}
        tabs={tabs}
        tabsLabel={t("console.people360.guardian.tabs")}
        onTabChange={setTab}
      >
        <Tabs.Panel id="overview">
          <GuardianOverview brief={brief} detail={detail} guardian={g} />
        </Tabs.Panel>
        {coach ? null : (
          <Tabs.Panel id="finance">
            <GuardianFinance guardian={g} />
          </Tabs.Panel>
        )}
        {coach ? null : (
          <Tabs.Panel id="documents">
            <GuardianDocuments detail={detail} guardian={g} />
          </Tabs.Panel>
        )}
        {coach ? null : (
          <Tabs.Panel id="activity">
            <ActivityPanel history="guardian" id={g.userId} type="guardian" />
          </Tabs.Panel>
        )}
      </Person360>

      {can ? (
        <CreateFlow
          key={session}
          data={{
            initial: toGuardianEntry(g),
            existing: [{ id: g.userId, label: name }],
            takenEmails: [],
            isFirst: false,
          }}
          flow={{
            ...formFlow,
            title: t("console.athletes.common.editName", { name }),
            submitLabel: t("console.athletes.guardian.save"),
          }}
          mode={{ kind: "stacked", id: EDIT_STACK_ID }}
          size="lg"
          subtitle={t(RELATIONSHIP_LABEL[g.relationship])}
          onSubmit={async (v) => {
            await upsert.mutateAsync(guardianUpsertInput(athleteId, v));
            notify.success(t("console.athletes.guardians.updated"));
          }}
        />
      ) : null}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
      {runner.host}
    </>
  );
}

/** The upsert body for the guardian form's values (link an account, or create a person). */
export function guardianUpsertInput(
  athleteId: Id<"athlete">,
  v: {
    mode: string;
    userId: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    relationship: string | null;
    isPrimary: boolean;
    canPickUp: boolean;
    custodyNote: string;
    channels: readonly string[];
    language: string;
    consentPhoto: boolean;
    consentMedical: boolean;
    consentTransport: boolean;
  },
) {
  return {
    athleteId,
    guardian:
      v.mode === "existing"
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
      language: (v.language === "ar" ? "ar" : "en") as "ar" | "en",
    },
    consents: {
      photo: v.consentPhoto,
      medical: v.consentMedical,
      transport: v.consentTransport,
    },
  };
}
