import type { FileRef, StaffPhotoRow } from "@academorix/api";
import {
  useEffectiveSettings,
  useReviewStaffPhoto,
  useSaveSetting,
  useSetStaffPhoto,
  useStaffPhotoQueue,
} from "@academorix/api/react";
import {
  checkRejectReason,
  staffPhotoMode,
  staffPhotoRequiresAcknowledgement,
  STAFF_PHOTO_MODES,
  type StaffPhotoMode,
} from "@academorix/domain";
import { Button, Description, Label, Radio, RadioGroup, Spinner, Switch } from "@heroui/react";
import { useId, useRef, useState } from "react";

import { AttentionChip, EmptyState, LifecycleChip } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useI18n, useT, useTn } from "@/components/i18n/i18n";
import {
  canApprove,
  canRemove,
  PHOTO_STATUS_LIFECYCLE,
  photoToSend,
  photoUsable,
  QUEUE_EMPTY_KEY,
  QUEUE_FILTERS,
  queueAvatarRole,
  queueCount,
  scanOutlastedPolling,
  staffPhotoFailure,
  staffPhotoFailureAction,
  stillChecking,
  type QueueFilter,
} from "@/functions/staff-photo.function";

import { ConfirmDialog } from "../crud";
import { useUrlView, ViewSegment } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { RoleAvatar } from "../role-avatar";
import { VerifiedPhotoMark } from "../staff-avatar";
import { OFFICIAL_PHOTO_TYPES, useCheckingPoll } from "../staff/official-photo-panel";
import { REQUIRE_ACK_SETTING } from "../staff/photo-notice";
import { STATUS_KEY } from "../staff/staff-photo";
import { useStaffLabels } from "../staff/staff-labels";
import { RowsSkeleton } from "../ui";
import { SettingsCard, SettingsErrorNote } from "./kit";

/*
 * Settings › Users and access › Photos (staff official photos, owner decision 2026-11-14): the
 * review queue for holders of `staff.photos.review` (owners / admins). Filters: photo needed,
 * waiting for approval, approved, with the server's counts. Per staff member: the current
 * (approved) photo and the waiting one side by side; Approve, Reject with a reason, Remove, and
 * "Add a photo for them" (approved at once, sent only after the upload has been checked). Above
 * it, the academy setting `staff.officialPhoto.missing` (warn / block) with its help, and
 * `staff.photo.requireAcknowledgement` (ACA-683: on by default, a photo is shown to others only
 * once its person acknowledged the notice line).
 *
 * The page shows the tab only when `useCan("staff.photos.review")` says so; every read and write
 * is re-checked by the server, and a refusal is toasted with its message.
 */

const MODE_SETTING = "staff.officialPhoto.missing";
/** How often the queue re-reads while a waiting photo is still being checked. */
const CHECKING_POLL_MS = 5000;

const FILTER_KEY = {
  needed: "staffPhoto.needed",
  pending: "staffPhoto.status.pending",
  approved: "staffPhoto.status.approved",
} as const;

const MODE_KEY = {
  warn: "setting.option.staffPhoto.warn",
  block: "setting.option.staffPhoto.block",
} as const;

/** The queue filter, kept in the URL (`?photos=`) so a reload or a shared link keeps it. */
export function useStaffPhotoFilter() {
  return useUrlView<QueueFilter>("photos", QUEUE_FILTERS, "needed");
}

export function StaffPhotosPanel() {
  return (
    <div className="space-y-6" data-testid="staff-photos-panel">
      <StaffPhotoModeCard />
      <StaffPhotoNoticeCard />
      <StaffPhotoQueueCard />
    </div>
  );
}

/** `staff.officialPhoto.missing`: warn (default) or block new assignments. */
function StaffPhotoModeCard() {
  const t = useT();
  const settings = useEffectiveSettings("tenant");
  const save = useSaveSetting();
  const entry = settings.data?.entries.find((e) => e.key === MODE_SETTING) ?? null;
  const mode = staffPhotoMode(entry?.value);

  const onChange = (next: StaffPhotoMode) => {
    if (!entry || next === mode) return;
    save.mutate(
      { scope: "tenant", key: MODE_SETTING, value: next, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => notify.success(t("settings.fw.saved")),
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <SettingsCard
      helper={t("console.staffPhoto.queue.mode.help")}
      title={t("console.staffPhoto.queue.mode.label")}
    >
      {settings.isPending ? (
        <RowsSkeleton label={t("console.staffPhoto.queue.mode.label")} rows={2} />
      ) : settings.isError ? (
        <SettingsErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <RadioGroup
          aria-label={t("console.staffPhoto.queue.mode.label")}
          isDisabled={!entry?.editable || save.isPending}
          value={mode}
          onChange={(v) => onChange(staffPhotoMode(v))}
        >
          <Description>{t("setting.staff.officialPhoto.missing.description")}</Description>
          {STAFF_PHOTO_MODES.map((m) => (
            <Radio key={m} value={m}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(MODE_KEY[m])}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
      )}
    </SettingsCard>
  );
}

/**
 * `staff.photo.requireAcknowledgement` (ACA-683, on by default): staff acknowledge "your photo is
 * shown to families and children" before others see their approved photo.
 */
function StaffPhotoNoticeCard() {
  const t = useT();
  const tn = useTn();
  const settings = useEffectiveSettings("tenant");
  const save = useSaveSetting();
  const entry = settings.data?.entries.find((e) => e.key === REQUIRE_ACK_SETTING) ?? null;
  const on = staffPhotoRequiresAcknowledgement(entry?.value);

  const onChange = (next: boolean) => {
    if (!entry || next === on) return;
    save.mutate(
      { scope: "tenant", key: REQUIRE_ACK_SETTING, value: next, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => notify.success(t("settings.fw.saved")),
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <SettingsCard
      helper={t("setting.staff.photo.requireAcknowledgement.description")}
      title={t("setting.staff.photo.requireAcknowledgement")}
    >
      {settings.isPending ? (
        <RowsSkeleton label={t("setting.staff.photo.requireAcknowledgement")} rows={1} />
      ) : settings.isError ? (
        <SettingsErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <Switch
          aria-label={t("setting.staff.photo.requireAcknowledgement")}
          data-testid="staff-photo-notice-setting"
          isDisabled={!entry?.editable || save.isPending}
          isSelected={on}
          onChange={onChange}
        >
          <Switch.Content className="type-small">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            {on
              ? tn("console.staffPhoto.notice.settingOn")
              : tn("console.staffPhoto.notice.settingOff")}
          </Switch.Content>
        </Switch>
      )}
    </SettingsCard>
  );
}

function StaffPhotoQueueCard() {
  const t = useT();
  const { format } = useI18n();
  const [filter, setFilter] = useStaffPhotoFilter();
  const queue = useStaffPhotoQueue(filter);
  const review = useReviewStaffPhoto();
  const set = useSetStaffPhoto();
  const [rejecting, setRejecting] = useState<StaffPhotoRow | null>(null);
  const [removing, setRemoving] = useState<StaffPhotoRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const rows = queue.data?.rows ?? [];
  const checkingIds = rows
    .filter(stillChecking)
    .map((r) => r.pendingFileId)
    .join(",");
  const refetch = queue.refetch;
  // The scan runs on the server: re-read while a waiting photo is still being checked (capped;
  // a newly sent photo starts the count again).
  useCheckingPoll(checkingIds !== "", refetch, CHECKING_POLL_MS, checkingIds);

  /**
   * A refused write: a newer photo reloads the queue; "still checking" offers a retry; a photo
   * already another staff member's clears the upload (`reset`) for a new one.
   */
  const failed = (e: unknown, retry?: () => void, reset?: () => void) => {
    const { reload, offerRetry, newUpload } = staffPhotoFailureAction(e, !!retry);
    if (reload) void refetch();
    if (newUpload) reset?.();
    notify.apiError(
      e,
      offerRetry && retry
        ? { action: { label: t("console.state.retry"), onPress: retry } }
        : undefined,
    );
  };

  const approve = (row: StaffPhotoRow) => {
    if (!row.pendingFileId) return;
    setBusy(row.staffId);
    review.mutate(
      { staffId: row.staffId, decision: "approve", pendingFileId: row.pendingFileId },
      {
        onSuccess: () => notify.success(t("staffPhoto.status.approved")),
        onError: (e) => failed(e, () => approve(row)),
        onSettled: () => setBusy(null),
      },
    );
  };

  const reject = async (row: StaffPhotoRow, typed: string) => {
    const checked = checkRejectReason(typed);
    if (!checked.ok) throw invalid(t("console.staffPhoto.queue.reasonHint"));
    if (!row.pendingFileId) return;
    try {
      await review.mutateAsync({
        staffId: row.staffId,
        decision: "reject",
        pendingFileId: row.pendingFileId,
        reason: checked.reason,
      });
      notify.success(t("staffPhoto.status.rejected"));
    } catch (e) {
      const kind = staffPhotoFailure(e);
      if (kind === "reasonNeeded") throw invalid(t("console.staffPhoto.queue.reasonHint"));
      // Someone sent a newer photo: close the dialog, reload the queue, say why.
      if (kind === "changed") return failed(e);
      throw e;
    }
  };

  const remove = (row: StaffPhotoRow) =>
    set.mutateAsync({ staffId: row.staffId, fileId: null }).catch((e: unknown) => failed(e));

  const addFor = (row: StaffPhotoRow, fileId: FileRef["id"], done: () => void, reset: () => void) =>
    set.mutate(
      { staffId: row.staffId, fileId },
      {
        onSuccess: () => {
          notify.success(t("staffPhoto.status.approved"));
          done();
        },
        onError: (e) => failed(e, () => addFor(row, fileId, done, reset), reset),
      },
    );

  const options = QUEUE_FILTERS.map((f) => {
    const n = queueCount(queue.data?.counts, f);
    const word = t(FILTER_KEY[f]);
    return {
      id: f,
      textValue: n === null ? word : `${word} ${format.number(n)}`,
      label: (
        <span className="flex items-center gap-1.5">
          {word}
          {n === null ? null : (
            <span className="type-caption text-muted tabular-nums">{format.number(n)}</span>
          )}
        </span>
      ),
    };
  });

  return (
    <SettingsCard
      action={
        <ViewSegment
          ariaLabel={t("console.staffPhoto.queue.tab")}
          options={options}
          value={filter}
          onChange={setFilter}
        />
      }
      flush
      title={t("console.staffPhoto.queue.tab")}
    >
      <div className="px-4 pb-2 sm:px-5">
        {queue.isPending ? (
          <RowsSkeleton label={t("console.staffPhoto.queue.tab")} rows={4} />
        ) : queue.isError ? (
          <SettingsErrorNote error={queue.error} onRetry={() => void queue.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            className="py-10"
            pictogram="coach"
            title={t(QUEUE_EMPTY_KEY[filter])}
            // The next step a reviewer has: add a photo for someone (approved at once). Nothing
            // to add when everyone already has an approved photo.
            why={filter === "needed" ? undefined : t("console.staffPhoto.queue.addHint")}
          />
        ) : (
          <ul className="divide-y divide-separator" data-testid="staff-photo-queue">
            {rows.map((row) => (
              <QueueRow
                key={row.staffId}
                busy={
                  busy === row.staffId || (set.isPending && set.variables?.staffId === row.staffId)
                }
                row={row}
                onAdd={(fileId, done, reset) => addFor(row, fileId, done, reset)}
                onApprove={() => approve(row)}
                onReject={() => setRejecting(row)}
                onRemove={() => setRemoving(row)}
              />
            ))}
          </ul>
        )}
      </div>
      <ReasonDialog
        confirmLabel={t("console.staffPhoto.queue.reject")}
        isOpen={rejecting !== null}
        reasonHint={t("console.staffPhoto.queue.reasonHint")}
        reasonLabel={t("console.staffPhoto.queue.reasonLabel")}
        title={t("console.staffPhoto.queue.reject")}
        body={rejecting ? <bdi dir="auto">{rejecting.name}</bdi> : null}
        onConfirm={(reason) => (rejecting ? reject(rejecting, reason) : Promise.resolve())}
        onOpenChange={(open) => !open && setRejecting(null)}
      />
      <ConfirmDialog
        isOpen={removing !== null}
        spec={
          removing
            ? {
                title: t("console.staffPhoto.queue.remove"),
                body: t("console.staffPhoto.queue.removeConfirm", { name: removing.name }),
                confirmLabel: t("console.staffPhoto.queue.remove"),
                tone: "danger",
              }
            : null
        }
        onConfirm={() => (removing ? remove(removing) : undefined)}
        onOpenChange={(open) => !open && setRemoving(null)}
      />
    </SettingsCard>
  );
}

/** A validation failure the reason dialog shows in its own words (`errorSentence`). */
function invalid(message: string) {
  return Object.assign(new Error(message), { code: "invalid_argument" });
}

function QueueRow({
  row,
  busy,
  onApprove,
  onReject,
  onRemove,
  onAdd,
}: {
  row: StaffPhotoRow;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onRemove: () => void;
  onAdd: (fileId: FileRef["id"], done: () => void, reset: () => void) => void;
}) {
  const t = useT();
  const l = useStaffLabels();
  const nameId = useId();
  const [adding, setAdding] = useState(false);
  const [upload, setUpload] = useState<FileRef | null>(null);
  const sent = useRef<string | null>(null);
  // The file last handed over still unchecked, and whether its scan outlasted the polling.
  const unchecked = useRef<string | null>(null);
  const [stalled, setStalled] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  /** Empty the dropzone (after a success, or for a new upload). */
  const clear = () => {
    setUpload(null);
    setStalled(false);
    sent.current = null;
    unchecked.current = null;
  };

  const send = (fileId: string) => {
    sent.current = fileId;
    onAdd(
      fileId as FileRef["id"],
      () => {
        setAdding(false);
        clear();
      },
      clear,
    );
  };

  // A photo added for someone is approved at once: send it only once the scan says clean.
  const onUpload = (file: FileRef | null) => {
    setUpload(file);
    setStalled(scanOutlastedPolling(file, unchecked.current));
    unchecked.current =
      file && (file.status === "scanning" || file.status === "pending") ? file.id : null;
    const fileId = photoToSend(file, sent.current, { waitForScan: true });
    if (fileId) send(fileId);
  };

  return (
    <li aria-labelledby={nameId} className="space-y-3 py-4" role="group">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {photoUsable(row.approvedUrl, failedUrl) ? (
            <span
              aria-label={t("staffPhoto.verifiedA11y", { name: row.name })}
              className="relative inline-flex size-16 shrink-0"
              role="img"
            >
              <img
                alt=""
                className="size-full rounded-full bg-surface object-cover"
                src={row.approvedUrl}
                onError={() => setFailedUrl(row.approvedUrl)}
              />
              <VerifiedPhotoMark size="lg" />
            </span>
          ) : (
            <RoleAvatar
              avatar={row.avatar ?? undefined}
              className="size-16"
              name={row.name}
              role={queueAvatarRole(row.title)}
              seed={row.userId}
              shape="circle"
            />
          )}
          <div className="min-w-0 space-y-1">
            <p className="font-semibold" id={nameId}>
              <bdi dir="auto">{row.name}</bdi>
            </p>
            <p className="type-small text-muted">
              {l.title(row.title)}
              {row.onTeams
                ? ` · ${t("console.staffPhoto.queue.onTeams", { count: row.onTeams })}`
                : ""}
            </p>
            <span className="flex flex-wrap items-center gap-1.5">
              <LifecycleChip
                label={t(STATUS_KEY[row.status])}
                status={PHOTO_STATUS_LIFECYCLE[row.status]}
              />
              {row.hasApproved ? null : (
                <AttentionChip label={t("staffPhoto.needed")} status="warning" />
              )}
            </span>
            {row.rejection && row.status === "rejected" ? (
              <p className="type-small text-muted">
                {t("console.staffPhoto.rejectedBecause", { reason: row.rejection.reason })}
              </p>
            ) : null}
          </div>
        </div>
        {row.pendingFileId ? (
          <div className="flex shrink-0 items-center gap-3">
            {row.pendingUrl ? (
              <img
                alt={t("staffPhoto.status.pending")}
                className="size-24 rounded-full bg-surface object-cover"
                src={row.pendingUrl}
              />
            ) : (
              <p className="type-small flex items-center gap-2 text-muted" role="status">
                <Spinner aria-hidden size="sm" />
                {t("console.staffPhoto.checking")}
              </p>
            )}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {row.pendingFileId ? (
          <>
            <Button
              isDisabled={busy || !canApprove(row)}
              size="sm"
              variant="primary"
              onPress={onApprove}
            >
              {t("console.staffPhoto.queue.approve")}
            </Button>
            <Button isDisabled={busy} size="sm" variant="secondary" onPress={onReject}>
              {t("console.staffPhoto.queue.reject")}
            </Button>
          </>
        ) : null}
        <Button
          aria-expanded={adding}
          isDisabled={busy}
          size="sm"
          variant="tertiary"
          onPress={() => setAdding((v) => !v)}
        >
          {t("console.staffPhoto.queue.add")}
        </Button>
        {canRemove(row) ? (
          <Button
            className="ms-auto"
            isDisabled={busy}
            size="sm"
            variant="danger-soft"
            onPress={onRemove}
          >
            {t("console.staffPhoto.queue.remove")}
          </Button>
        ) : null}
      </div>
      {adding ? (
        <FileDropzone
          accept={OFFICIAL_PHOTO_TYPES}
          description={t("console.staffPhoto.queue.addHint")}
          isDisabled={busy}
          label={t("console.staffPhoto.queue.add")}
          purpose="staff_official_photo"
          value={upload}
          onChange={onUpload}
        />
      ) : null}
      {adding && stalled && upload ? (
        // The scan outlasted the dropzone's polling: the server may finish it any moment.
        <p className="type-small flex flex-wrap items-center gap-2 text-muted" role="status">
          {t("error.code.tenancy_staff_photo_still_checking")}
          <Button isDisabled={busy} size="sm" variant="tertiary" onPress={() => send(upload.id)}>
            {t("console.state.retry")}
          </Button>
        </p>
      ) : null}
    </li>
  );
}
