import {
  revokeAttemptKey,
  useChangeWidgetKeySites,
  useCreateWidgetKey,
  useDismissWidgetHost,
  useRevokeWidgetKey,
  useRotateWidgetKey,
} from "@academorix/api/react";
import type { WidgetKeysWire, WidgetKeyWire, WidgetOldKeyWire } from "@academorix/domain";
import {
  ArrowRotateRight,
  CircleCheck,
  CircleInfo,
  CircleXmark,
  Clock,
  Flask,
  Key,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  Modal,
  Radio,
  RadioGroup,
  Skeleton,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { Fragment, useState } from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import {
  formatDate,
  formatDateTime,
  formatShortDate,
  formatTime,
} from "@/components/dashboard/format";
import {
  ErrorState,
  Notice,
  StatusChip,
  SummaryTable,
  notify,
  type SummaryColumn,
} from "@/components/platform";

import { ConfirmItsYou, needsStepUp } from "./confirm-its-you";
import { ConnectCards } from "./connect-cards";
import { useWidgetT } from "./strings";
import { daysUntil } from "./widgets-model";

/*
 * The Keys tab of /website/widgets (canvas EmbedKeys; study 03 §8): the academy's publishable keys
 * with their allowed sites, last use, who made them and their state; a "seen on a site not on this
 * key's list" row under a key ("Add it to this key", "Not ours"); the old keys (rotated keys still
 * running out, stopped keys kept 90 days); and the Rotate, Revoke and "Confirm it's you" dialogs.
 * Everything is the server's answer (`GET /marketing/site/widget-keys`); the limits, `canManage`
 * and every refusal come from there.
 */

type Query = {
  data?: WidgetKeysWire;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
};

const host = (site: string) => site.replace(/^https?:\/\//, "");

/** "Today, 10:12", "Yesterday", "13 Nov, 18:40". */
export function useWhen() {
  const w = useWidgetT();
  return (iso: string | null, withTime = true): string => {
    if (!iso) return "";
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
    if (same(d, today))
      return withTime
        ? w("console.website.widgets.when.todayAt", { time: formatTime(iso) })
        : w("console.website.widgets.when.today");
    if (same(d, yesterday)) return w("console.website.widgets.when.yesterday");
    const day = formatShortDate(iso.slice(0, 10));
    return withTime ? `${day}, ${formatTime(iso)}` : day;
  };
}

export function KeysTab({
  query,
  creating,
  onCreating,
}: {
  query: Query;
  creating: boolean;
  onCreating: (open: boolean) => void;
}) {
  const w = useWidgetT();
  const [rotating, setRotating] = useState<WidgetKeyWire | null>(null);
  const [revoking, setRevoking] = useState<{
    id: string;
    name: string;
    prefix: string;
    host: string;
  } | null>(null);

  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data!;
  const full = data.keys.length >= data.limit;

  return (
    <div className="flex flex-col gap-6">
      {full ? (
        <Notice kind="warning">
          {w("console.website.widgets.keys.full", { limit: data.limit, sites: data.siteLimit })}
        </Notice>
      ) : null}
      <section
        aria-label={w("console.website.widgets.tab.keys")}
        className="overflow-hidden rounded-xl border border-separator bg-surface"
      >
        {data.keys.length ? (
          <KeysTable
            canManage={data.canManage}
            keys={data.keys}
            onRevoke={(k) =>
              setRevoking({
                id: k.id,
                name: k.name,
                prefix: k.prefix,
                host: host(k.sites[0]?.site ?? ""),
              })
            }
            onRotate={setRotating}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <Key aria-hidden className="size-6 text-muted" />
            <b className="type-h3">{w("console.website.widgets.keys.none.title")}</b>
            <p className="type-small max-w-prose text-muted">
              {w("console.website.widgets.keys.none.why")}
            </p>
            {data.canManage ? (
              <Button className="mt-2" variant="secondary" onPress={() => onCreating(true)}>
                <Plus aria-hidden className="size-4" />
                {w("console.website.widgets.keys.new")}
              </Button>
            ) : null}
          </div>
        )}
      </section>
      {data.old.length ? (
        <OldKeys
          canManage={data.canManage}
          limit={data.limit}
          old={data.old}
          onStop={(o) => setRevoking({ id: o.id, name: o.name, prefix: o.prefix, host: "" })}
        />
      ) : null}
      <ConnectCards canManage={data.canManage} connections={data.connections} screen="keys" />
      <RotateDialog keyRow={rotating} onClose={() => setRotating(null)} />
      <RevokeFlow target={revoking} onClose={() => setRevoking(null)} />
      <NewKeyDialog isOpen={creating} siteLimit={data.siteLimit} onOpenChange={onCreating} />
    </div>
  );
}

function TableSkeleton() {
  const w = useWidgetT();
  return (
    <div
      aria-busy
      aria-label={w("console.website.widgets.loading")}
      className="flex flex-col gap-3"
    >
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}

/** The key's state, in a word and an icon (colour is never the only signal). */
function KeyStatus({ k }: { k: WidgetKeyWire }) {
  const w = useWidgetT();
  if (k.status === "test")
    return (
      <StatusChip
        icon={Flask}
        label={w("console.website.widgets.keys.status.test")}
        tone="accent"
      />
    );
  if (k.status === "unused")
    return (
      <StatusChip
        icon={Clock}
        label={w("console.website.widgets.keys.status.unused")}
        tone="default"
      />
    );
  return (
    <StatusChip
      icon={CircleCheck}
      label={w("console.website.widgets.keys.status.working")}
      tone="success"
    />
  );
}

function KindTag({ kind }: { kind: "live" | "test" }) {
  const w = useWidgetT();
  return (
    <Chip color={kind === "live" ? "accent" : "default"} size="sm" variant="soft">
      {w(`console.website.widgets.keys.kind.${kind}`)}
    </Chip>
  );
}

function KeysTable({
  keys,
  canManage,
  onRotate,
  onRevoke,
}: {
  keys: readonly WidgetKeyWire[];
  canManage: boolean;
  onRotate: (k: WidgetKeyWire) => void;
  onRevoke: (k: WidgetKeyWire) => void;
}) {
  const w = useWidgetT();
  const when = useWhen();
  const phone = useMediaQuery("(max-width: 639px)");
  const seen = keys.flatMap((k) => k.seenElsewhere.map((s) => ({ k, s })));
  const columns: SummaryColumn<WidgetKeyWire>[] = [
    {
      id: "key",
      header: w("console.website.widgets.keys.col.key"),
      cell: (k) => (
        <span className="flex flex-col gap-0.5">
          <b className="type-small font-semibold!">{k.name}</b>
          <bdi className="type-caption font-mono! text-muted" dir="ltr">
            {k.prefix}…
          </bdi>
        </span>
      ),
    },
    {
      id: "kind",
      header: w("console.website.widgets.keys.col.kind"),
      cell: (k) => <KindTag kind={k.kind} />,
    },
    {
      id: "sites",
      header: w("console.website.widgets.keys.col.sites"),
      cell: (k) =>
        k.sites.length ? (
          <span className="type-small">
            <bdi dir="ltr">{host(k.sites[0]!.site)}</bdi>
            {k.sites.length > 1 ? (
              <span className="type-caption ms-1 text-muted">
                {w("console.website.widgets.keys.more", { count: k.sites.length - 1 })}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="type-small text-muted">{w("console.website.widgets.keys.noSites")}</span>
        ),
    },
    {
      id: "lastUsed",
      header: w("console.website.widgets.keys.col.lastUsed"),
      cell: (k) => (
        <span className="type-small tabular-nums">
          {k.lastUsedAt ? when(k.lastUsedAt) : w("console.website.widgets.keys.notUsed")}
        </span>
      ),
    },
    {
      id: "madeBy",
      header: w("console.website.widgets.keys.col.madeBy"),
      cell: (k) => (
        <span className="type-small flex items-center gap-2">
          <StaffAvatar
            decorative
            className="size-6"
            name={k.createdByName}
            role="admin"
            userId={k.createdById}
          />
          <span>{k.createdByName}</span>
        </span>
      ),
    },
    {
      id: "status",
      header: w("console.website.widgets.keys.col.status"),
      cell: (k) => <KeyStatus k={k} />,
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("console.website.widgets.keys.col.actions")}</span>,
      align: "end",
      cell: (k) =>
        canManage ? (
          <span className="flex justify-end gap-2">
            <Button
              aria-label={w("console.website.widgets.keys.rotateA11y", { name: k.name })}
              size="sm"
              variant="outline"
              onPress={() => onRotate(k)}
            >
              {/* rtl-physical: a rotation arrow turns the same way in every language */}
              <ArrowRotateRight aria-hidden className="size-4" />
              {w("console.website.widgets.keys.rotate")}
            </Button>
            <Button
              aria-label={w("console.website.widgets.keys.revokeA11y", { name: k.name })}
              className="border-danger text-danger"
              size="sm"
              variant="outline"
              onPress={() => onRevoke(k)}
            >
              {w("console.website.widgets.keys.revoke")}
            </Button>
          </span>
        ) : null,
    },
  ];
  const seenRow = (k: WidgetKeyWire, site: WidgetKeyWire["seenElsewhere"][number]) => (
    <SeenElsewhere
      canManage={canManage}
      host={site.host}
      keyId={k.id}
      keyName={k.name}
      times={site.times}
    />
  );
  // Phone: the shared cards, then the "seen on" notes, each naming its key.
  if (phone)
    return (
      <>
        <SummaryTable
          caption={w("console.website.widgets.tab.keys")}
          columns={columns}
          getRowId={(k) => k.id}
          rows={keys}
        />
        {seen.length ? (
          <ul className="flex flex-col gap-1 border-t border-separator p-1.5">
            {seen.map(({ k, s }) => (
              <li key={`${k.id}:${s.host}`} className="rounded-lg bg-warning-soft px-3 py-2.5">
                {seenRow(k, s)}
              </li>
            ))}
          </ul>
        ) : null}
      </>
    );
  // Wider: the board's table, a key's "seen on" note as a full-width row right under it.
  const th =
    "px-4 py-3 text-start type-caption font-semibold! tracking-[0.06em] text-muted uppercase rtl:tracking-normal rtl:normal-case";
  return (
    <div className="overflow-x-auto">
      <table className="type-small w-full min-w-[880px]">
        <caption className="sr-only">{w("console.website.widgets.tab.keys")}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} className={clsx(th, c.align === "end" && "text-end")} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((k, i) => (
            <Fragment key={k.id}>
              <tr className="border-t border-separator">
                {columns.map((c) => (
                  <td
                    key={c.id}
                    className={clsx("px-3 py-2.5 align-middle", c.align === "end" && "text-end")}
                  >
                    {c.cell(k, i)}
                  </td>
                ))}
              </tr>
              {k.seenElsewhere.map((s) => (
                <tr key={`${k.id}:${s.host}`} className="bg-warning-soft">
                  <td className="px-3 py-2.5" colSpan={columns.length}>
                    {seenRow(k, s)}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Seen on a site not on this key's list: blog…, 14 times this week." with its two actions. */
function SeenElsewhere({
  keyId,
  keyName,
  host: site,
  times,
  canManage,
}: {
  keyId: string;
  keyName: string;
  host: string;
  times: number | null;
  canManage: boolean;
}) {
  const w = useWidgetT();
  const add = useChangeWidgetKeySites();
  const dismiss = useDismissWidgetHost();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="type-small flex min-w-0 grow items-start gap-2">
        <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          {w("console.website.widgets.keys.seen.lead", { name: keyName })}{" "}
          <b>
            <bdi dir="ltr">{site}</bdi>
          </b>
          {", "}
          {times === null
            ? w("console.website.widgets.keys.seen.fewTimes")
            : w("console.website.widgets.keys.seen.times", { count: times })}{" "}
          {w("console.website.widgets.keys.seen.then")}
        </span>
      </p>
      {canManage ? (
        <span className="flex gap-2">
          <Button
            isPending={add.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              add.mutate(
                { id: keyId, add: `https://${site}` },
                {
                  onSuccess: () =>
                    notify.success(w("console.website.widgets.keys.seen.added", { host: site })),
                  onError: (e) => notify.apiError(e),
                },
              )
            }
          >
            {w("console.website.widgets.keys.seen.add")}
          </Button>
          <Button
            isPending={dismiss.isPending}
            size="sm"
            variant="ghost"
            onPress={() =>
              dismiss.mutate({ id: keyId, host: site }, { onError: (e) => notify.apiError(e) })
            }
          >
            {w("console.website.widgets.keys.seen.notOurs")}
          </Button>
        </span>
      ) : null}
    </div>
  );
}

/** Old keys: rotated keys still running out, and stopped keys kept 90 days. */
function OldKeys({
  old,
  limit,
  canManage,
  onStop,
}: {
  old: readonly WidgetOldKeyWire[];
  limit: number;
  canManage: boolean;
  onStop: (o: WidgetOldKeyWire) => void;
}) {
  const w = useWidgetT();
  const navigate = useNavigate();
  const line = (o: WidgetOldKeyWire): string => {
    if (o.status === "ending")
      return w(
        o.byName ? "console.website.widgets.old.endingBy" : "console.website.widgets.old.ending",
        {
          date: formatShortDate(o.rotatedAt!.slice(0, 10)),
          name: o.byName,
          until: formatDateTime(o.endsAt!),
        },
      );
    const parts: string[] = [];
    if (o.rotatedAt && o.endsAt && !o.revokedAt)
      parts.push(
        w("console.website.widgets.old.graceEnded", {
          date: formatShortDate(o.rotatedAt.slice(0, 10)),
          ended: formatDate(o.endsAt.slice(0, 10)),
        }),
      );
    else if (o.rotatedAt && !o.endsAt)
      parts.push(
        w("console.website.widgets.old.rotatedNow", {
          date: formatShortDate(o.rotatedAt.slice(0, 10)),
        }),
      );
    else if (o.revokedAt)
      parts.push(
        w(
          o.byName
            ? "console.website.widgets.old.revokedBy"
            : "console.website.widgets.old.revoked",
          {
            date: formatShortDate(o.revokedAt.slice(0, 10)),
            name: o.byName,
          },
        ),
      );
    if (o.stillOn) parts.push(w("console.website.widgets.old.stillOn", { host: o.stillOn }));
    return parts.join(" ");
  };
  return (
    <section
      aria-labelledby="widget-old-keys"
      className="overflow-hidden rounded-xl border border-separator bg-surface"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-separator px-4 py-3">
        <h2 className="type-small font-semibold!" id="widget-old-keys">
          {w("console.website.widgets.old.title")}
        </h2>
        <span className="type-caption text-muted">
          {w("console.website.widgets.old.caption", { limit })}
        </span>
      </div>
      <ul className="flex flex-col gap-1 p-1.5">
        {old.map((o) => (
          <li key={o.id} className="flex flex-wrap items-start gap-3 rounded-lg px-2.5 py-2.5">
            <Key aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="flex min-w-0 grow basis-64 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <b className="type-small font-semibold!">
                  {o.rotatedAt
                    ? w("console.website.widgets.old.before", {
                        name: o.name,
                        date: formatShortDate(o.rotatedAt.slice(0, 10)),
                      })
                    : o.name}
                </b>
                <bdi className="type-caption font-mono! text-muted" dir="ltr">
                  {o.prefix}…
                </bdi>
              </span>
              <span className="type-small text-muted">{line(o)}</span>
            </span>
            {o.status === "ending" ? (
              <StatusChip
                icon={Clock}
                label={w("console.website.widgets.old.endsIn", { count: daysUntil(o.endsAt!) })}
                tone="warning"
              />
            ) : (
              <StatusChip
                icon={CircleXmark}
                label={w("console.website.widgets.old.stopped")}
                tone="danger"
              />
            )}
            {o.status === "ending" && canManage ? (
              <Button size="sm" variant="danger-soft" onPress={() => onStop(o)}>
                {w("console.website.widgets.old.stopNow")}
              </Button>
            ) : o.status === "stopped" && o.replacedBy ? (
              <Button size="sm" variant="ghost" onPress={() => void navigate("new")}>
                {w("console.website.widgets.old.newCode")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Rotate: a new key with the same sites; the old one keeps working 7 days, or stops now. */
function RotateDialog({ keyRow, onClose }: { keyRow: WidgetKeyWire | null; onClose: () => void }) {
  const w = useWidgetT();
  const rotate = useRotateWidgetKey();
  const [grace, setGrace] = useState<"keep" | "stop">("keep");
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
  return (
    <Modal.Backdrop isOpen={!!keyRow} onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="sm">
        <Modal.Dialog data-editor-modal="">
          <Modal.CloseTrigger aria-label={w("console.website.widgets.dialog.close")} />
          <Modal.Header className="flex flex-col items-start gap-0.5">
            <Modal.Heading className="type-h3">
              {w("console.website.widgets.rotate.title", { name: keyRow?.name ?? "" })}
            </Modal.Heading>
            <span className="type-small text-muted">
              <bdi className="font-mono" dir="ltr">
                {keyRow?.prefix}…
              </bdi>
              {" · "}
              {w("console.website.widgets.rotate.sites", { count: keyRow?.sites.length ?? 0 })}
            </span>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <p className="type-small">{w("console.website.widgets.rotate.body")}</p>
            <RadioGroup
              aria-label={w("console.website.widgets.rotate.old")}
              className="flex flex-col gap-2"
              value={grace}
              onChange={(v) => setGrace(v as "keep" | "stop")}
            >
              <Radio className="group" value="keep">
                <Radio.Content className="flex items-start gap-3 rounded-lg border border-separator p-3 group-data-[selected=true]:border-accent group-data-[selected=true]:bg-accent-soft">
                  <Radio.Control className="mt-0.5">
                    <Radio.Indicator />
                  </Radio.Control>
                  <span className="flex flex-col gap-0.5">
                    <Label className="type-small font-semibold!">
                      {w("console.website.widgets.rotate.keep")}
                    </Label>
                    <Description className="type-caption text-muted">
                      {w("console.website.widgets.rotate.keepHint", {
                        until: formatDateTime(until),
                      })}
                    </Description>
                  </span>
                </Radio.Content>
              </Radio>
              <Radio className="group" value="stop">
                <Radio.Content className="flex items-start gap-3 rounded-lg border border-separator p-3 group-data-[selected=true]:border-accent group-data-[selected=true]:bg-accent-soft">
                  <Radio.Control className="mt-0.5">
                    <Radio.Indicator />
                  </Radio.Control>
                  <span className="flex flex-col gap-0.5">
                    <Label className="type-small font-semibold!">
                      {w("console.website.widgets.rotate.stop")}
                    </Label>
                    <Description className="type-caption text-muted">
                      {w("console.website.widgets.rotate.stopHint")}
                    </Description>
                  </span>
                </Radio.Content>
              </Radio>
            </RadioGroup>
            <p className="type-small flex items-start gap-2 text-muted">
              <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{w("console.website.widgets.rotate.notCounted")}</span>
            </p>
          </Modal.Body>
          <Modal.Footer className="flex justify-end gap-2">
            <Button variant="ghost" onPress={onClose}>
              {w("console.website.widgets.dialog.cancel")}
            </Button>
            <Button
              isPending={rotate.isPending}
              onPress={() =>
                keyRow &&
                rotate.mutate(
                  { id: keyRow.id, grace: grace === "keep" },
                  {
                    onSuccess: () => {
                      notify.success(
                        w("console.website.widgets.rotate.done", { name: keyRow.name }),
                      );
                      onClose();
                    },
                    onError: (e) => notify.apiError(e),
                  },
                )
              }
            >
              {w("console.website.widgets.rotate.confirm")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Revoke (and "Stop it now"): the dialog, then "Confirm it's you" when the server asks for a fresh
 * second factor, then the same revoke again with the same idempotency key.
 */
function RevokeFlow({
  target,
  onClose,
}: {
  target: { id: string; name: string; prefix: string; host: string } | null;
  onClose: () => void;
}) {
  const w = useWidgetT();
  const revoke = useRevokeWidgetKey();
  const [reason, setReason] = useState("");
  const [attempt, setAttempt] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    setReason("");
    setAttempt(null);
    setConfirming(false);
    setError(null);
    onClose();
  };

  const send = (key: string) =>
    target &&
    revoke.mutate(
      { id: target.id, reason: reason.trim() || undefined, idempotencyKey: key },
      {
        onSuccess: () => {
          notify.success(w("console.website.widgets.revoke.done", { name: target.name }));
          done();
        },
        onError: (e) => {
          if (needsStepUp(e)) setConfirming(true);
          else setError(w("console.website.widgets.revoke.failed"));
        },
      },
    );

  const start = () => {
    const key = attempt ?? revokeAttemptKey();
    setAttempt(key);
    send(key);
  };

  return (
    <>
      <AlertDialog.Backdrop
        isOpen={!!target && !confirming}
        onOpenChange={(o) => (o ? null : done())}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[460px]" data-editor-modal="">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <AlertDialog.Heading>
                  {w("console.website.widgets.revoke.title", { name: target?.name ?? "" })}
                </AlertDialog.Heading>
                <span className="type-small text-muted">
                  <bdi className="font-mono" dir="ltr">
                    {target?.prefix}…
                  </bdi>
                  {target?.host ? (
                    <>
                      {" · "}
                      <bdi dir="ltr">{target.host}</bdi>
                    </>
                  ) : null}
                </span>
              </span>
            </AlertDialog.Header>
            <AlertDialog.Body className="flex flex-col gap-3">
              <ul className="type-small flex flex-col gap-2">
                <li className="flex items-start gap-2">
                  <CircleXmark aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                  <span>{w("console.website.widgets.revoke.atOnce")}</span>
                </li>
                <li className="flex items-start gap-2">
                  <TriangleExclamation
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                  <span>
                    {target?.host
                      ? w("console.website.widgets.revoke.linkOn", { host: target.host })
                      : w("console.website.widgets.revoke.link")}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>{w("console.website.widgets.revoke.kept")}</span>
                </li>
              </ul>
              <TextField className="w-full" name="reason" value={reason} onChange={setReason}>
                <Label>
                  {w("console.website.widgets.revoke.why")}{" "}
                  <span className="type-caption text-muted">
                    {w("console.website.widgets.optional")}
                  </span>
                </Label>
                <Input
                  maxLength={200}
                  placeholder={w("console.website.widgets.revoke.whyPlaceholder")}
                />
                <Description>{w("console.website.widgets.revoke.whyHint")}</Description>
              </TextField>
              {error ? (
                <p className="type-small text-danger" role="alert">
                  {error}
                </p>
              ) : null}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="tertiary" onPress={done}>
                {w("console.website.widgets.revoke.keep")}
              </Button>
              <Button isPending={revoke.isPending && !confirming} variant="danger" onPress={start}>
                {w("console.website.widgets.revoke.confirm")}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
      <ConfirmItsYou
        detail={
          target?.host
            ? w("console.website.widgets.confirm.detailOn", {
                prefix: `${target.prefix}…`,
                host: target.host,
              })
            : `${target?.prefix ?? ""}…`
        }
        isOpen={!!target && confirming}
        what={w("console.website.widgets.confirm.what", { name: target?.name ?? "" })}
        onCancel={() => setConfirming(false)}
        onConfirmed={() => {
          setConfirming(false);
          if (attempt) send(attempt);
        }}
      />
    </>
  );
}

/** "New key": a name, live or test (test keys also take http://localhost), the first site. */
function NewKeyDialog({
  isOpen,
  siteLimit,
  onOpenChange,
}: {
  isOpen: boolean;
  siteLimit: number;
  onOpenChange: (open: boolean) => void;
}) {
  const w = useWidgetT();
  const create = useCreateWidgetKey();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"live" | "test">("live");
  const [site, setSite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setName("");
    setSite("");
    setKind("live");
    setError(null);
    onOpenChange(false);
  };
  const submit = () => {
    if (!name.trim()) return setError(w("console.website.widgets.newKey.nameRequired"));
    create.mutate(
      { name: name.trim(), kind, sites: site.trim() ? [site.trim()] : [] },
      {
        onSuccess: (k) => {
          notify.success(w("console.website.widgets.newKey.done", { name: k.name }));
          close();
        },
        onError: (e) =>
          setError(e instanceof Error ? e.message : w("console.website.widgets.newKey.failed")),
      },
    );
  };
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : close())}>
      <Modal.Container size="sm">
        <Modal.Dialog data-editor-modal="">
          <Modal.CloseTrigger aria-label={w("console.website.widgets.dialog.close")} />
          <Modal.Header>
            <Modal.Heading className="type-h3">
              {w("console.website.widgets.newKey.title")}
            </Modal.Heading>
          </Modal.Header>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Modal.Body className="flex flex-col gap-4">
              <TextField
                isRequired
                autoFocus
                className="w-full"
                name="name"
                value={name}
                onChange={setName}
              >
                <Label>{w("console.website.widgets.newKey.name")}</Label>
                <Input
                  maxLength={60}
                  placeholder={w("console.website.widgets.newKey.namePlaceholder")}
                />
              </TextField>
              <RadioGroup
                className="flex flex-col gap-2"
                value={kind}
                onChange={(v) => setKind(v as "live" | "test")}
              >
                <Label>{w("console.website.widgets.newKey.kind")}</Label>
                {(["live", "test"] as const).map((k) => (
                  <Radio key={k} className="group" value={k}>
                    <Radio.Content className="flex items-start gap-3 rounded-lg border border-separator p-3 group-data-[selected=true]:border-accent group-data-[selected=true]:bg-accent-soft">
                      <Radio.Control className="mt-0.5">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="flex flex-col gap-0.5">
                        <Label className="type-small font-semibold!">
                          {w(`console.website.widgets.newKey.${k}`)}
                        </Label>
                        <Description className="type-caption text-muted">
                          {w(`console.website.widgets.newKey.${k}Hint`)}
                        </Description>
                      </span>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
              <TextField
                className="w-full"
                isInvalid={!!error}
                name="site"
                value={site}
                onChange={setSite}
              >
                <Label>
                  {w("console.website.widgets.newKey.site")}{" "}
                  <span className="type-caption text-muted">
                    {w("console.website.widgets.optional")}
                  </span>
                </Label>
                <Input
                  dir="ltr"
                  inputMode="url"
                  placeholder={w("console.website.widgets.sites.addPlaceholder")}
                />
                {error ? (
                  <FieldError>{error}</FieldError>
                ) : (
                  <Description>
                    {w("console.website.widgets.newKey.siteHint", { limit: siteLimit })}
                  </Description>
                )}
              </TextField>
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" onPress={close}>
                {w("console.website.widgets.dialog.cancel")}
              </Button>
              <Button isPending={create.isPending} type="submit">
                <Key aria-hidden className="size-4" />
                {w("console.website.widgets.newKey.confirm")}
              </Button>
            </Modal.Footer>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
