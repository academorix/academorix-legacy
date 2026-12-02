import { PageState } from "@/components/platform/page-states";
import { AttentionChip, EligibilityChip, Notice } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { SelectedMark } from "@/components/platform/selected-mark";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import type {
  PlacementOption,
  QueueDocument,
  RegistrationDetail,
  RegistrationView,
} from "@academorix/api";
import {
  useAdminRegistration,
  useAdminRegistrations,
  useDecideRegistration,
  useDocumentQueue,
  usePublishedForm,
  useRegistrationKit,
} from "@academorix/api/react";
import { formatMoney, type RegistrationDecision, type RegistrationId } from "@academorix/domain";
import { describeSubmission, localize, type StoredForm } from "@academorix/forms/stored";
import {
  CircleCheck,
  CircleXmark,
  Ellipsis,
  FileText,
  Lock,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Description,
  Dropdown,
  Input,
  Label,
  Radio,
  RadioGroup,
  SearchField,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import { useNow } from "@/hooks/use-now";

import { useAllowed } from "../athletes/use-allowed";
import { ReviewPill, useCareCan } from "../care/kit";
import { NotePrompt } from "../commerce/kit";
import { errorMessage, ResourcePageHeader, runWithToast, ShortcutButton } from "../crud";
import { useMediaQuery } from "../crud/use-media-query";
import {
  DrawerSection,
  RecordPagerControl,
  ResourceDrawer,
  RouteDrawer,
  useOptionalRouteOverlay,
  usePublishListOrder,
} from "../drawer";
import { formatDate } from "../format";
import { PageTabs, useUrlView } from "../layout";
import { SportTag } from "../programme";
import { ErrorNote, RowsSkeleton } from "../ui";
import { TrialistVideoSection } from "../trials/trial-video";
import {
  formatDateTime,
  programmeName,
  RegistrationChip,
  StatusChip,
  useEnrollmentLabels,
} from "./kit";
import { RegistrationKit } from "./registration-kit";
import { kitGoesBack, kitSummary } from "./registration-kit-model";
import {
  reviewChecks,
  reviewSummary,
  type ReviewCheck,
  type ReviewCheckId,
} from "./registration-review-model";
import {
  afterDecision,
  oldestToReview,
  openRequestId,
  QUEUE_TABS,
  queueRows,
  requestAge,
  shownRequestId,
  tabCounts,
  type QueueTab,
  type RequestAge,
} from "./registrations-model";

/*
 * /enrollment/registrations — the review queue (RegistrationReview board): requests for a place
 * from the family app, the academy's public link and the front desk. On a wide window the queue
 * (search, To review / Waitlisted / Decided with counts, newest first) sits beside the open
 * request: its answers, the checks before deciding, the consents, the place on a team and a
 * sticky foot with what accepting does, Decline and Accept. Below the wide layout a request
 * opens the review drawer. Accept creates the athlete, the first membership and the first
 * invoice (the same write as Register athlete); a full team's choice turns Accept into Add to
 * waitlist; Decline asks for the reason the family reads.
 */

/** The list key the queue publishes its order under, for the open request's pager. */
const QUEUE_LIST = "registrations-queue";

/**
 * "3 days", "1 hour" in the person's language, through the shared formatter
 * (`useI18n().format`, @academorix/i18n): the UI language with the academy's region and digits.
 */
function useAgeWords(): (age: RequestAge) => string {
  const { format } = useI18n();
  return (age) => format.number(age.value, { style: "unit", unit: age.unit, unitDisplay: "long" });
}

export function RegistrationsView() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const wide = useMediaQuery("(min-width: 1024px)");
  const now = useNow();
  const ageWords = useAgeWords();
  const list = useAdminRegistrations();
  const canRegister = useAllowed("athletes", "create");
  const canEditForms = useCareCan("settings.tenant.edit");
  const [tab, setTab] = useUrlView<QueueTab>("tab", QUEUE_TABS, "review");
  const [text, setText] = useState("");

  const rows = list.data ?? [];
  const counts = tabCounts(rows);
  const visible = queueRows(rows, tab, text);
  const visibleIds = useMemo(() => visible.map((r) => r.id), [visible]);
  usePublishListOrder(QUEUE_LIST, visibleIds);
  const addressId = openRequestId(pathname);
  const listPath = addressId
    ? pathname.slice(0, pathname.lastIndexOf("/"))
    : pathname.replace(/\/$/, "");
  const shownId = shownRequestId(visible, rows, addressId);
  const shown = rows.find((r) => r.id === shownId) ?? null;
  const open = (id: string | null, replace = false) =>
    void navigate(
      { pathname: id ? `${listPath}/${encodeURIComponent(id)}` : listPath, search },
      { replace },
    );
  const oldest = oldestToReview(rows, now);

  const tabLabel: Record<QueueTab, string> = {
    review: t("console.enrollment.registrations.tab.review"),
    waitlisted: t("console.enrollment.registrations.tab.waitlisted"),
    decided: t("console.enrollment.registrations.tab.decided"),
  };
  const emptyTab: Record<QueueTab, string> = {
    review: t("console.enrollment.registrations.queue.emptyReview"),
    waitlisted: t("console.enrollment.registrations.queue.emptyWaitlisted"),
    decided: t("console.enrollment.registrations.queue.emptyDecided"),
  };

  return (
    <div className="space-y-4">
      <ResourcePageHeader
        description={
          <>
            {t("console.enrollment.registrations.description")}{" "}
            {oldest
              ? t("console.enrollment.registrations.waitingReviewOldest", {
                  count: counts.review,
                  age: ageWords(oldest),
                })
              : t("console.enrollment.registrations.nothingWaiting")}
          </>
        }
        secondary={
          canEditForms || canRegister ? (
            <>
              {canEditForms ? (
                <Button variant="secondary" onPress={() => void navigate("/settings/forms")}>
                  <FileText aria-hidden className="size-4" />
                  {t("console.enrollment.registrations.registrationForm")}
                </Button>
              ) : null}
              {canRegister ? (
                <Button variant="secondary" onPress={() => void navigate("/people/athletes/new")}>
                  <Plus aria-hidden className="size-4" />
                  {t("console.athletes.register.title")}
                </Button>
              ) : null}
            </>
          ) : undefined
        }
        title={t("console.enrollment.registrations.title")}
      />
      {list.isPending ? (
        <RowsSkeleton label={t("console.enrollment.registrations.loading")} />
      ) : list.isError ? (
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          pictogram="exam"
          title={t("console.enrollment.registrations.empty")}
          why={t("console.enrollment.registrations.emptyHint")}
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
          <Card
            aria-label={t("console.enrollment.registrations.queue.label")}
            className="min-w-0 gap-0 p-0"
            data-testid="registration-queue"
            role="region"
          >
            <div className="space-y-3 p-3">
              <SearchField
                aria-label={t("console.enrollment.registrations.queue.search")}
                value={text}
                onChange={setText}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input
                    placeholder={t("console.enrollment.registrations.searchPlaceholder")}
                  />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <PageTabs<QueueTab>
                ariaLabel={t("console.enrollment.registrations.queue.tabs")}
                panelClassName="hidden"
                param={false}
                tabs={QUEUE_TABS.map((id) => ({ id, label: tabLabel[id], count: counts[id] }))}
                value={tab}
                onChange={setTab}
              />
            </div>
            {visible.length === 0 ? (
              <p className="type-small border-t border-separator px-3 py-6 text-center text-muted">
                {text.trim() ? t("console.enrollment.registrations.queue.noMatch") : emptyTab[tab]}
              </p>
            ) : (
              <ul className="m-0 list-none divide-y divide-separator border-t border-separator p-0">
                {visible.map((r) => (
                  <li key={r.id}>
                    <QueueItem
                      age={ageWords(requestAge(r.submittedAt, now))}
                      chosen={wide && r.id === shownId}
                      r={r}
                      onPress={() => open(r.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            <footer className="type-small flex items-center justify-between gap-2 border-t border-separator px-3 py-2 text-muted">
              <span>{t("console.enrollment.registrations.queue.newestFirst")}</span>
              <span className="tabular-nums">
                {t("console.enrollment.registrations.queue.shownOf", {
                  shown: visible.length,
                  total: counts[tab],
                })}
              </span>
            </footer>
          </Card>
          {wide && shown ? (
            <RegistrationReview
              key={shown.id}
              id={shown.id}
              mode="pane"
              onDecided={() => open(afterDecision(visible, shown.id), true)}
              onMove={(id) => open(id, true)}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

/** One request in the queue: the child, age · programme · team, where it came from, and its age. */
function QueueItem({
  r,
  age,
  chosen,
  onPress,
}: {
  r: RegistrationView;
  age: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  return (
    <button
      aria-current={chosen ? "true" : undefined}
      className={clsx(
        "flex min-h-11 w-full flex-col gap-1 px-3 py-2.5 text-start transition-colors hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus",
        chosen && "bg-accent-soft",
      )}
      type="button"
      onClick={onPress}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {r.child.firstName} {r.child.lastName}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <RegistrationChip status={r.status} />
          <SelectedMark shown={chosen} />
        </span>
      </span>
      <span className="flex items-start justify-between gap-2">
        <span className="type-small min-w-0 text-muted">
          {t("console.enrollment.registrations.queue.line", {
            age: r.age,
            programme: programmeName(r.sportKey),
            team:
              r.resultTeamName ??
              r.preferredTeamName ??
              t("console.enrollment.registrations.anyTeam"),
          })}
          <span className="block">{labels.registrationChannel(r.channel)}</span>
        </span>
        <span className="type-small shrink-0 text-muted tabular-nums">{age}</span>
      </span>
    </button>
  );
}

// --- the review: a drawer below the wide layout, the pane beside the queue on it ---------------

export function RegistrationDetailRoute() {
  const { id } = useParams();
  const { t } = useI18n();
  // On a wide window the page shows the request beside the queue; the drawer is for narrow ones.
  const wide = useMediaQuery("(min-width: 1024px)");
  if (wide) return null;
  return (
    <RouteDrawer
      kind="registration"
      ariaLabel={t("console.enrollment.registrations.registration")}
      size="lg"
    >
      <RegistrationReview id={id as RegistrationId} mode="drawer" />
    </RouteDrawer>
  );
}

type ReviewMode = "drawer" | "pane";

function RegistrationReview({
  id,
  mode,
  onDecided,
  onMove,
}: {
  id: RegistrationId;
  mode: ReviewMode;
  onDecided?: () => void;
  onMove?: (id: string) => void;
}) {
  const { t } = useI18n();
  const q = useAdminRegistration(id);
  if (q.isPending || q.isError) {
    const body = q.isPending ? (
      <RowsSkeleton label={t("console.enrollment.registrations.loading")} />
    ) : (
      <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
    );
    return mode === "drawer" ? (
      <ResourceDrawer title={t("console.enrollment.registrations.registration")}>
        {body}
      </ResourceDrawer>
    ) : (
      <Card className="min-w-0 p-4">{body}</Card>
    );
  }
  return <LoadedReview detail={q.data} mode={mode} onDecided={onDecided} onMove={onMove} />;
}

function LoadedReview({
  detail,
  mode,
  onDecided,
  onMove,
}: {
  detail: RegistrationDetail;
  mode: ReviewMode;
  onDecided?: () => void;
  onMove?: (id: string) => void;
}) {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const navigate = useNavigate();
  const decide = useDecideRegistration();
  // The kit handed out so far (the Kit section reads the same query): declining puts it back.
  const kit = useRegistrationKit(detail.registration.id, kitGoesBack(detail.registration.status));
  const overlay = useOptionalRouteOverlay();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [declining, setDeclining] = useState(false);

  const { registration: r, placements, lead, duplicateOf } = detail;
  const chosen =
    placements.find((p) => p.teamId === (teamId ?? r.preferredTeamId ?? placements[0]?.teamId)) ??
    null;
  const reviewable = r.can.review;
  const checks = reviewChecks(
    { registration: r, placements, duplicateOf },
    chosen?.teamId ?? null,
    override,
  );
  const child = r.child.firstName;
  const guardian = `${r.guardian.firstName} ${r.guardian.lastName}`;

  const act = (decision: RegistrationDecision, reason?: string) =>
    runWithToast(
      () =>
        decide.mutateAsync({
          registrationId: r.id,
          decision,
          teamId: chosen?.teamId,
          planId: chosen?.plan?.id,
          promoCode: decision === "accept" ? promoCode.trim() || undefined : undefined,
          reason,
          ageOverride: override || undefined,
        }),
      decision === "accept"
        ? t("console.enrollment.registrations.accepted", {
            child,
            team: chosen?.teamName ?? "",
            guardian: r.guardian.firstName,
          })
        : decision === "waitlist"
          ? t("console.enrollment.registrations.waitlisted", {
              child,
              team: chosen?.teamName ?? "",
            })
          : decision === "decline"
            ? t("console.enrollment.registrations.declined")
            : t("console.enrollment.registrations.markedInReview"),
    ).then((ok) => {
      if (ok && decision !== "start_review") {
        if (overlay) overlay.handleSuccess();
        else onDecided?.();
      }
      return ok;
    });

  const accepting = chosen ? chosen.free > 0 : false;
  const primaryLabel = chosen
    ? accepting
      ? t("console.enrollment.registrations.acceptInto", { team: chosen.teamName })
      : t("console.enrollment.registrations.addToWaitlist")
    : null;
  const primaryDisabled = accepting && chosen !== null && !chosen.eligible && !override;
  const primaryPress = () => void act(accepting ? "accept" : "waitlist");

  // What accepting (or waitlisting) does, said before the press (the board's sticky foot).
  const consequence = !chosen
    ? null
    : !accepting
      ? t("console.enrollment.registrations.consequence.waitlist", { child, team: chosen.teamName })
      : chosen.plan
        ? t("console.enrollment.registrations.consequence.accept", {
            child,
            plan: chosen.plan.name,
            price: formatMoney(chosen.plan.price),
            guardian,
          })
        : t("console.enrollment.registrations.consequence.acceptNoPlan", {
            child,
            team: chosen.teamName,
          });

  const received = `${labels.registrationChannel(r.channel)} · ${t("console.enrollment.registrations.receivedOn", { date: formatDateTime(r.submittedAt) })}`;

  const duplicate = duplicateOf ? (
    <Notice
      actions={
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void navigate(`/people/athletes/${encodeURIComponent(duplicateOf.id)}`)}
        >
          {t("console.enrollment.registrations.compare")}
        </Button>
      }
      kind="warning"
    >
      <span>
        <strong>{t("console.enrollment.registrations.duplicateTitle")}</strong>{" "}
        {t("console.enrollment.registrations.duplicateBody", { name: duplicateOf.name })}
      </span>
    </Notice>
  ) : null;

  const answers = (
    <DrawerSection title={t("console.enrollment.registrations.answersTitle")}>
      <AnswerList
        items={[
          {
            label: t("console.enrollment.registrations.child"),
            value: `${r.child.firstName} ${r.child.lastName} · ${
              r.child.gender === "female"
                ? t("console.enrollment.registrations.girl")
                : t("console.enrollment.registrations.boy")
            }`,
          },
          {
            label: t("console.enrollment.registrations.dob"),
            value: t("console.enrollment.registrations.dobValue", {
              date: formatDate(r.child.dateOfBirth),
              age: r.age,
            }),
          },
          {
            label: t("console.enrollment.registrations.programme"),
            value: r.preferredTeamName
              ? t("console.enrollment.registrations.askedForTeam", {
                  programme: programmeName(r.sportKey),
                  team: r.preferredTeamName,
                })
              : `${programmeName(r.sportKey)} · ${t("console.enrollment.registrations.anyTeam")}`,
          },
          {
            label: t("console.enrollment.registrations.guardian"),
            value: `${guardian} · ${
              r.guardian.userId
                ? t("console.enrollment.registrations.familyAccount")
                : t("console.enrollment.registrations.noAccount")
            }`,
          },
          { label: t("console.enrollment.registrations.email"), value: r.guardian.email },
          {
            label: t("console.enrollment.registrations.phone"),
            value: r.guardian.phone ?? "—",
          },
          {
            // Health answers are special category: they move to the medical card on accept and
            // are never shown in the review (the board's "Answered. Not shown here").
            label: t("console.enrollment.registrations.health"),
            value: r.child.medicalNotes ? (
              <span className="space-y-1">
                <span className="flex items-center gap-1.5 font-medium">
                  <Lock aria-hidden className="size-3.5 shrink-0" />
                  {t("console.enrollment.registrations.healthHidden")}
                </span>
                <span className="block text-muted">
                  {t("console.enrollment.registrations.healthWhere")}
                </span>
              </span>
            ) : (
              t("console.enrollment.registrations.healthNone")
            ),
          },
          {
            label: t("console.enrollment.registrations.marketing"),
            value: r.marketingConsent
              ? t("console.enrollment.registrations.consented")
              : t("console.enrollment.registrations.noConsent"),
          },
          ...(lead
            ? [
                {
                  label: t("console.enrollment.registrations.lead"),
                  value: t("console.enrollment.registrations.fromCrm", {
                    stage: labels.leadStage(lead.stage),
                  }),
                },
              ]
            : []),
          ...(r.message
            ? [
                {
                  label: t("console.enrollment.registrations.familyMessage"),
                  value: `“${r.message}”`,
                },
              ]
            : []),
        ]}
      />
    </DrawerSection>
  );

  const consents = (
    <DrawerSection title={t("console.enrollment.registrations.consents")}>
      <div className="flex flex-wrap gap-1.5">
        <StatusChip
          icon={r.marketingConsent ? CircleCheck : CircleXmark}
          label={
            r.marketingConsent
              ? t("console.enrollment.registrations.consentNewsYes")
              : t("console.enrollment.registrations.consentNewsNo")
          }
          tone={r.marketingConsent ? "success" : "default"}
        />
      </div>
    </DrawerSection>
  );

  const evidence = (
    <>
      {reviewable ? <ReviewChecks checks={checks} /> : null}
      {consents}
      {r.form ? <RegistrationAnswers form={r.form} /> : null}
      {/* Trial-day video (video.trialDay): the trialist's clips and stats when this request
          came from a trial; hidden for anyone the server doesn't answer. */}
      <TrialistVideoSection registrationId={r.id} />
      {r.result?.athleteId ? <RegistrationDocuments athleteId={r.result.athleteId} /> : null}
      {/* Kit from stock (ACA-2888): hand it out here; declining or withdrawing puts it back. */}
      <RegistrationKit registration={r} />
      {r.status === "declined" && r.declineReason ? (
        <DrawerSection title={t("console.enrollment.registrations.declinedSection")}>
          <p className="type-small">{r.declineReason}</p>
        </DrawerSection>
      ) : null}
      {!reviewable && r.result?.teamId ? (
        <DrawerSection title={t("console.enrollment.registrations.outcome")}>
          <AnswerList
            items={[
              {
                label: t("console.enrollment.registrations.team"),
                value: r.resultTeamName ?? "—",
              },
              {
                label: t("console.enrollment.registrations.athlete"),
                value: r.result.athleteId
                  ? t("console.enrollment.registrations.created")
                  : t("console.enrollment.registrations.notYet"),
              },
              {
                label: t("console.enrollment.registrations.firstInvoice"),
                value: r.result.invoiceId ?? "—",
              },
            ]}
          />
        </DrawerSection>
      ) : null}
    </>
  );

  const placement = reviewable ? (
    <DrawerSection title={t("console.enrollment.registrations.placeOnTeam")}>
      {placements.length === 0 ? (
        <p className="type-small text-muted">
          {t("console.enrollment.registrations.noTeams", { programme: programmeName(r.sportKey) })}
        </p>
      ) : (
        <RadioGroup
          aria-label={t("console.enrollment.registrations.team")}
          className={clsx("gap-2", mode === "pane" && "grid sm:grid-cols-2")}
          value={chosen?.teamId ?? null}
          onChange={(v) => {
            setTeamId(v);
            setOverride(false);
          }}
        >
          {placements.map((p) => (
            <PlacementRow key={p.teamId} p={p} preferred={p.teamId === r.preferredTeamId} />
          ))}
        </RadioGroup>
      )}
      {chosen && !chosen.eligible && chosen.free > 0 ? (
        <Checkbox isSelected={override} onChange={setOverride}>
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <Label>{t("console.enrollment.registrations.ageOverride")}</Label>
          </Checkbox.Content>
        </Checkbox>
      ) : null}
      {chosen?.plan && chosen.free > 0 ? (
        <TextField
          fullWidth
          maxLength={40}
          name="promoCode"
          value={promoCode}
          onChange={setPromoCode}
        >
          <Label>{t("console.enrollment.registrations.promoCode")}</Label>
          <Input autoCapitalize="characters" autoComplete="off" />
          <Description>{t("console.enrollment.registrations.promoCodeHint")}</Description>
        </TextField>
      ) : null}
      {decide.isError ? (
        <p className="type-small text-danger" role="alert">
          {errorMessage(decide.error)}
        </p>
      ) : null}
    </DrawerSection>
  ) : null;

  const kitOut = kitSummary(kit.data?.kit ?? [], r.status).handedOut;
  const declinePrompt = (
    <NotePrompt
      required
      confirmLabel={t("console.enrollment.registrations.declineRegistration")}
      description={
        kitOut > 0 ? (
          <>
            {t("console.enrollment.registrations.declineHint")}{" "}
            {t("console.enrollment.registrations.kit.declineGoesBack", { count: kitOut })}
          </>
        ) : (
          t("console.enrollment.registrations.declineHint")
        )
      }
      isOpen={declining}
      label={t("console.enrollment.registrations.reason")}
      title={t("console.enrollment.registrations.declineTitle", { child })}
      tone="danger"
      onOpenChange={setDeclining}
      onSubmit={(reason) => act("decline", reason)}
    />
  );

  if (mode === "drawer")
    return (
      <ResourceDrawer
        footerStart={
          reviewable && consequence ? (
            <p className="type-small max-w-md text-muted">{consequence}</p>
          ) : undefined
        }
        meta={
          <>
            <RegistrationChip status={r.status} />
            <SportTag sportKey={r.sportKey} />
            {r.waitlistPosition ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {t("console.enrollment.registrations.waitlistPosition", {
                    position: r.waitlistPosition,
                  })}
                </Chip.Label>
              </Chip>
            ) : null}
          </>
        }
        primary={
          reviewable && primaryLabel
            ? {
                label: primaryLabel,
                onPress: primaryPress,
                isPending: decide.isPending,
                isDisabled: primaryDisabled,
                access: accepting
                  ? { resource: "registrations", action: "approve" }
                  : { resource: "registrations", action: "edit" },
              }
            : undefined
        }
        secondary={
          reviewable
            ? [
                ...(r.status === "submitted"
                  ? [
                      {
                        label: t("console.enrollment.registrations.markInReview"),
                        onPress: () => void act("start_review"),
                        variant: "secondary" as const,
                      },
                    ]
                  : []),
                {
                  label: t("console.enrollment.registrations.decline"),
                  onPress: () => setDeclining(true),
                  variant: "danger-soft" as const,
                },
              ]
            : []
        }
        subtitle={received}
        title={`${r.child.firstName} ${r.child.lastName}`}
      >
        <div className="space-y-6">
          {duplicate}
          {answers}
          {evidence}
          {placement}
        </div>
        {declinePrompt}
      </ResourceDrawer>
    );

  const title = `${r.child.firstName} ${r.child.lastName}`;
  return (
    <Card
      aria-label={title}
      className="min-w-0 gap-0 p-0"
      data-testid="registration-pane"
      role="region"
    >
      <header className="space-y-3 border-b border-separator p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <h2 className="type-h3 [overflow-wrap:anywhere]">{title}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <RegistrationChip status={r.status} />
              <SportTag sportKey={r.sportKey} />
              {r.waitlistPosition ? (
                <Chip size="sm" variant="soft">
                  <Chip.Label>
                    {t("console.enrollment.registrations.waitlistPosition", {
                      position: r.waitlistPosition,
                    })}
                  </Chip.Label>
                </Chip>
              ) : null}
              <span className="type-small text-muted">{received}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onMove ? <RecordPagerControl spec={{ list: QUEUE_LIST, id: r.id, onMove }} /> : null}
            {reviewable && r.status === "submitted" ? (
              <Dropdown>
                <Button
                  isIconOnly
                  aria-label={t("console.enrollment.registrations.moreActions", { child })}
                  size="sm"
                  variant="ghost"
                >
                  <Ellipsis aria-hidden className="size-4" />
                </Button>
                <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
                  <Dropdown.Menu
                    aria-label={t("console.enrollment.registrations.moreActions", { child })}
                    onAction={(key) => {
                      if (String(key) === "review") void act("start_review");
                    }}
                  >
                    <Dropdown.Item
                      id="review"
                      textValue={t("console.enrollment.registrations.markInReview")}
                    >
                      <Label>{t("console.enrollment.registrations.markInReview")}</Label>
                    </Dropdown.Item>
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            ) : null}
          </div>
        </div>
        {duplicate}
      </header>
      <div className="grid lg:grid-cols-2">
        <div className="min-w-0 space-y-6 p-4">{answers}</div>
        <div className="min-w-0 space-y-6 border-t border-separator p-4 lg:border-s lg:border-t-0">
          {evidence}
        </div>
      </div>
      {placement ? <div className="border-t border-separator p-4">{placement}</div> : null}
      {reviewable && primaryLabel ? (
        <footer className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-b-surface border-t border-separator bg-surface p-4">
          <p className="type-small me-auto min-w-0 max-w-xl grow basis-64 text-muted">
            {consequence}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="danger-soft" onPress={() => setDeclining(true)}>
              {t("console.enrollment.registrations.decline")}
            </Button>
            <ShortcutButton
              isDisabled={primaryDisabled}
              isPending={decide.isPending}
              label={primaryLabel}
              shortcut="primary"
              variant="primary"
              onPress={primaryPress}
            />
          </div>
        </footer>
      ) : null}
      {declinePrompt}
    </Card>
  );
}

/** The request's answers as label and value rows (the board's ANSWERS list). */
function AnswerList({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="type-small grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5">
      {items.map((f) => (
        <div key={f.label} className="contents">
          <dt className="text-muted">{f.label}</dt>
          <dd className="m-0 [overflow-wrap:anywhere]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PlacementRow({ p, preferred }: { p: PlacementOption; preferred: boolean }) {
  const { t } = useI18n();
  return (
    <Radio
      className="w-full rounded-control border border-separator data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft"
      value={p.teamId}
    >
      <Radio.Content className="w-full items-start p-3">
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label className="flex flex-wrap items-center gap-1.5 font-medium">
            {p.teamName}
            {preferred ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>{t("console.enrollment.registrations.askedFor")}</Chip.Label>
              </Chip>
            ) : null}
            {p.free > 0 ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.enrollment.registrations.free", { count: p.free })}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={TriangleExclamation}
                label={
                  p.waiting
                    ? t("console.enrollment.registrations.fullWaiting", { count: p.waiting })
                    : t("console.enrollment.registrations.full")
                }
                tone="warning"
              />
            )}
            {!p.eligible ? (
              <StatusChip
                icon={TriangleExclamation}
                label={t("console.enrollment.registrations.age")}
                tone="danger"
              />
            ) : null}
          </Label>
          <p className="type-small text-muted">
            {p.branchName} · {p.ageGroup} · <span className="type-data">{p.enrolled}</span>/
            <span className="type-data">{p.capacity}</span>{" "}
            {t("console.enrollment.registrations.enrolled")}
            {p.openOffers
              ? ` · ${t("console.enrollment.registrations.heldByOffers", { count: p.openOffers })}`
              : ""}
            {p.window
              ? ` · ${p.window.name}${p.window.remaining !== null ? ` (${t("console.enrollment.registrations.left", { count: p.window.remaining })})` : ""}`
              : ""}
          </p>
          {p.ageNote ? <p className="type-small text-danger">{p.ageNote}</p> : null}
          {p.free === 0 ? (
            <p className="type-small text-muted">
              {t("console.enrollment.registrations.fullTurnsWaitlist")}
            </p>
          ) : p.plan ? (
            <p className="type-small text-muted">
              {t("console.enrollment.registrations.firstInvoicePlan", {
                plan: p.plan.name,
                price: formatMoney(p.plan.price),
              })}
            </p>
          ) : null}
        </span>
      </Radio.Content>
    </Radio>
  );
}

/**
 * The academy's own questions (row 12.37), read with the labels of the version the family
 * answered — a newer published version never relabels an older request.
 */
function RegistrationAnswers({ form }: { form: NonNullable<RegistrationView["form"]> }) {
  const { t, locale } = useI18n();
  const version = usePublishedForm({ key: form.key, version: form.version });
  const locales = [locale, "en"];
  // The service validated it with `storedFormSchema` on save and publish.
  const doc = version.data?.document as unknown as StoredForm | undefined;
  const show = (v: unknown): string =>
    v === null || v === undefined || v === ""
      ? "—"
      : typeof v === "boolean"
        ? v
          ? t("console.enrollment.registrations.answerYes")
          : t("console.enrollment.registrations.answerNo")
        : Array.isArray(v)
          ? v.map(show).join(", ")
          : String(v);
  return (
    <DrawerSection
      title={t("console.enrollment.registrations.answers", {
        form: (doc && localize(doc.title, locales)) ?? form.key,
        version: form.version,
      })}
    >
      <PageState
        error={version.error}
        isPending={!doc}
        onRetry={() => void version.refetch()}
        rows={2}
      >
        {doc ? (
          <AnswerList
            items={describeSubmission(doc, form.answers, { locales }).map((a) => ({
              label: a.label,
              value: show(a.value),
            }))}
          />
        ) : null}
      </PageState>
    </DrawerSection>
  );
}

const CHECK_LABEL = {
  duplicate: "console.enrollment.registrations.check.duplicate",
  age: "console.enrollment.registrations.check.age",
  place: "console.enrollment.registrations.check.place",
  plan: "console.enrollment.registrations.check.plan",
  medical: "console.enrollment.registrations.check.medical",
  account: "console.enrollment.registrations.check.account",
} as const satisfies Record<ReviewCheckId, string>;

const CHECK_NOTE = {
  duplicate: {
    ok: "console.enrollment.registrations.check.duplicate.ok",
    review: "console.enrollment.registrations.check.duplicate.review",
    blocked: "console.enrollment.registrations.check.duplicate.review",
  },
  age: {
    ok: "console.enrollment.registrations.check.age.ok",
    review: "console.enrollment.registrations.check.age.review",
    blocked: "console.enrollment.registrations.check.age.blocked",
  },
  place: {
    ok: "console.enrollment.registrations.check.place.ok",
    review: "console.enrollment.registrations.check.place.review",
    blocked: "console.enrollment.registrations.check.place.review",
  },
  plan: {
    ok: "console.enrollment.registrations.check.plan.ok",
    review: "console.enrollment.registrations.check.plan.review",
    blocked: "console.enrollment.registrations.check.plan.review",
  },
  medical: {
    ok: "console.enrollment.registrations.check.medical.ok",
    review: "console.enrollment.registrations.check.medical.review",
    blocked: "console.enrollment.registrations.check.medical.review",
  },
  account: {
    ok: "console.enrollment.registrations.check.account.ok",
    review: "console.enrollment.registrations.check.account.review",
    blocked: "console.enrollment.registrations.check.account.review",
  },
} as const;

/** What the reviewer looks at before deciding: one line each, a word and an icon, never colour alone. */
function ReviewChecks({ checks }: { checks: readonly ReviewCheck[] }) {
  const { t } = useI18n();
  const sum = reviewSummary(checks);
  return (
    <DrawerSection title={t("console.enrollment.registrations.checks")}>
      <p className="type-small text-muted" role="status">
        {sum.blocked
          ? t("console.enrollment.registrations.checksBlocked", { count: sum.blocked })
          : sum.review
            ? t("console.enrollment.registrations.checksReview", { count: sum.review })
            : t("console.enrollment.registrations.checksClear")}
      </p>
      <ul className="m-0 list-none divide-y divide-separator p-0">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="type-small block font-medium">{t(CHECK_LABEL[c.id])}</span>
              <span className="type-small block text-muted">{t(CHECK_NOTE[c.id][c.status])}</span>
            </span>
            {c.status === "ok" ? (
              <EligibilityChip status="eligible" />
            ) : (
              <AttentionChip status={c.status === "blocked" ? "blocked" : "review"} />
            )}
          </li>
        ))}
      </ul>
    </DrawerSection>
  );
}

function DocumentRow({ d }: { d: QueueDocument }) {
  const { t } = useI18n();
  const scan = useFileScan(d.file?.id);
  const help = d.file ? fileScanHelpKey(scan.state) : null;
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-small font-medium">{d.label ?? d.typeLabel}</span>
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <ReviewPill state={d.state} />
          {d.file ? (
            <FileScanChip state={scan.state} />
          ) : (
            <span className="type-small text-muted">
              {t("console.enrollment.registrations.docNoFile")}
            </span>
          )}
        </span>
      </div>
      {help ? <p className="type-small text-muted">{t(help)}</p> : null}
    </li>
  );
}

/**
 * The athlete's documents, once the request has become an athlete. The documents service decides
 * who reads them; a person without the right sees nothing here. A request that is not yet an
 * athlete has no documents to show (the server holds none for it).
 */
function RegistrationDocuments({
  athleteId,
}: {
  athleteId: NonNullable<NonNullable<RegistrationView["result"]>["athleteId"]>;
}) {
  const { t } = useI18n();
  const can = useCareCan("documents.manage");
  const queue = useDocumentQueue({ athleteId }, can);
  if (!can) return null;
  return (
    <DrawerSection title={t("console.enrollment.registrations.documents")}>
      <PageState
        error={queue.error}
        isPending={!queue.data}
        onRetry={() => void queue.refetch()}
        rows={2}
      >
        {queue.data ? (
          queue.data.rows.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.enrollment.registrations.docsNone")}
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-separator p-0">
              {queue.data.rows.map((d) => (
                <DocumentRow key={d.id} d={d} />
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </DrawerSection>
  );
}
