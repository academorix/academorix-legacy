import { isApiError, newIdempotencyKey, stableErrorCode } from "@academorix/api";
import type { RegistrationKitLine, RegistrationView, ShopStockLevel } from "@academorix/api";
import {
  useAdminShopStock,
  useHandOutRegistrationKit,
  useRegistrationKit,
} from "@academorix/api/react";
import { useActiveScope, useScopeLabel } from "@academorix/tenancy";
import { Archive, CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useMemo, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { Notice } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";

import { runWithToast } from "../crud";
import { DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDateTime } from "../format";
import { SelectField } from "../pickers";
import { StatusChip } from "./kit";
import {
  handOutDraft,
  kitGoesBack,
  kitLineState,
  kitLinesNewestFirst,
  kitOffered,
  kitSummary,
  MAX_KIT_LINES,
  shelfBranches,
  shelfItems,
  type Quantities,
  type ShelfItem,
} from "./registration-kit-model";

/*
 * The Kit section of the registration review (ACA-2888, the screen of ACA-1912): staff hand kit out
 * from a branch's stock while they review a request. "Hand out kit" opens a sheet that lists the
 * items and sizes on the shelf; staff type how many of each, then confirm. The section shows what
 * was handed out, and says that declining or withdrawing the request puts it back on the shelf
 * (the server does that through an outbox, so a closed request's lines read "Going back on the
 * shelf" until each one shows its reversal, then "Back on the shelf").
 *
 * The server answers for everything that matters: who may hand kit out (`registrations.review`;
 * commerce also needs `orders.manage` to read the shelf), which requests are still open for it, and
 * whether the shelf covers a line. A person it refuses sees no Kit section. Quantities are whole
 * numbers of items. A write adds one idempotency key per hand-out, reused when the same hand-out is
 * pressed again, so a retry never takes stock twice.
 */

/** The Kit section for one request; draws nothing for a person the server does not let read it. */
export function RegistrationKit({ registration: r }: { registration: RegistrationView }) {
  const { t } = useI18n();
  const closed = kitGoesBack(r.status);
  const q = useRegistrationKit(r.id, closed);
  const [open, setOpen] = useState(false);
  const child = r.child.firstName;

  // No right to read the kit (staff without `registrations.review`), or no Shop to hand it from.
  if (isApiError(q.error, "permission_denied") || stableErrorCode(q.error) === "money_module_off")
    return null;

  const lines = q.data ? kitLinesNewestFirst(q.data.kit) : [];
  const sum = kitSummary(lines, r.status);

  return (
    <DrawerSection
      action={
        q.data && kitOffered(r.status) ? (
          <Button
            aria-label={t("console.enrollment.registrations.kit.handOutFor", { child })}
            size="sm"
            variant="secondary"
            onPress={() => setOpen(true)}
          >
            {t("console.enrollment.registrations.kit.handOut")}
          </Button>
        ) : undefined
      }
      title={t("console.enrollment.registrations.kit.title")}
    >
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.enrollment.registrations.kit.loading")}
        rows={2}
        onRetry={() => void q.refetch()}
      >
        {q.data ? (
          <div className="space-y-3">
            <p className="type-small text-muted" role="status">
              {lines.length === 0
                ? t("console.enrollment.registrations.kit.none")
                : [
                    sum.handedOut > 0
                      ? t("console.enrollment.registrations.kit.summaryOut", {
                          count: sum.handedOut,
                        })
                      : null,
                    sum.putBack > 0
                      ? t("console.enrollment.registrations.kit.summaryBack", {
                          count: sum.putBack,
                        })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </p>
            {lines.length > 0 ? (
              <ul className="m-0 list-none divide-y divide-separator p-0">
                {lines.map((line) => (
                  <KitLineRow key={line.movementId} closed={closed} line={line} />
                ))}
              </ul>
            ) : null}
            {closed ? (
              <Notice kind="info">{t("console.enrollment.registrations.kit.hintClosed")}</Notice>
            ) : (
              <p className="type-small text-muted">
                {t("console.enrollment.registrations.kit.hintOpen")}
              </p>
            )}
          </div>
        ) : null}
      </PageState>
      <HandOutSheet isOpen={open} registration={r} onOpenChange={setOpen} />
    </DrawerSection>
  );
}

/** One line of kit: the item and size, how many, when, and whether it is still out. */
function KitLineRow({ line, closed }: { line: RegistrationKitLine; closed: boolean }) {
  const { t } = useI18n();
  const state = kitLineState(line);
  const going = closed && state === "handedOut";
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="type-small block font-medium [overflow-wrap:anywhere]">
          {line.productName}
          {line.variant ? (
            <span className="text-muted">
              {" · "}
              {t("console.enrollment.registrations.kit.size", { size: line.variant })}
            </span>
          ) : null}
        </span>
        <span className="type-small block text-muted">
          {line.reversedAt
            ? t("console.enrollment.registrations.kit.backOn", {
                date: formatDateTime(line.reversedAt),
              })
            : t("console.enrollment.registrations.kit.issuedOn", {
                date: formatDateTime(line.issuedAt),
              })}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="type-data">
          {t("console.enrollment.registrations.kit.quantity", { count: line.quantity })}
        </span>
        {state === "putBack" ? (
          <StatusChip
            icon={Archive}
            label={t("console.enrollment.registrations.kit.state.putBack")}
            tone="default"
          />
        ) : going ? (
          <StatusChip
            icon={Clock}
            label={t("console.enrollment.registrations.kit.state.goingBack")}
            tone="warning"
          />
        ) : (
          <StatusChip
            icon={CircleCheck}
            label={t("console.enrollment.registrations.kit.state.handedOut")}
            tone="success"
          />
        )}
      </span>
    </li>
  );
}

const FORM_ID = "registration-kit-hand-out";

/** The hand-out sheet: pick the branch, type how many of each item, confirm. */
function HandOutSheet({
  registration: r,
  isOpen,
  onOpenChange,
}: {
  registration: RegistrationView;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const title = t("console.enrollment.registrations.kit.sheetTitle", { child: r.child.firstName });
  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="md" onOpenChange={onOpenChange}>
      {isOpen ? (
        <HandOutBody registration={r} title={title} onDone={() => onOpenChange(false)} />
      ) : null}
    </OverlaySheet>
  );
}

function HandOutBody({
  registration: r,
  title,
  onDone,
}: {
  registration: RegistrationView;
  title: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const scopeLabel = useScopeLabel();
  const { scope } = useActiveScope();
  const stock = useAdminShopStock();
  const handOut = useHandOutRegistrationKit();
  const levels = useMemo<readonly ShopStockLevel[]>(() => stock.data?.levels ?? [], [stock.data]);
  const branches = useMemo(() => shelfBranches(levels), [levels]);
  const [picked, setPicked] = useState<string | null>(null);
  // The header's branch when it has stock, else the first branch with any: a view filter only.
  const scopeId =
    branches.find((b) => b.scopeId === picked)?.scopeId ??
    branches.find((b) => b.scopeId === scope?.id)?.scopeId ??
    branches[0]?.scopeId ??
    null;
  const branch = branches.find((b) => b.scopeId === scopeId) ?? null;
  const shelf = useMemo(() => shelfItems(levels, scopeId), [levels, scopeId]);
  const [typed, setTyped] = useState<Quantities>({});
  const [note, setNote] = useState("");
  const draft = handOutDraft(shelf, typed);
  // One key per hand-out: pressing the same hand-out again (a retry) replays the first answer.
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);

  const submit = async () => {
    if (!draft.ready || scopeId === null) return;
    const fingerprint = JSON.stringify([r.id, scopeId, draft.items, note.trim()]);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, key: newIdempotencyKey() };
    const ok = await runWithToast(
      () =>
        handOut.mutateAsync({
          idempotencyKey: attempt.current?.key,
          registrationId: r.id,
          scopeId,
          items: draft.items,
          note: note.trim() || null,
        }),
      t("console.enrollment.registrations.kit.done"),
    );
    if (ok) {
      attempt.current = null;
      onDone();
    }
  };

  const noAccess = isApiError(stock.error, "permission_denied");

  return (
    <ResourceDrawer
      primary={{
        label: t("console.enrollment.registrations.kit.confirm", { count: draft.total }),
        form: FORM_ID,
        isPending: handOut.isPending,
        isDisabled: !draft.ready,
      }}
      subtitle={t("console.enrollment.registrations.kit.sheetHint")}
      title={title}
    >
      {noAccess ? (
        <Notice kind="warning">{t("console.enrollment.registrations.kit.noAccess")}</Notice>
      ) : (
        <PageState
          error={stock.error}
          isPending={stock.isPending}
          label={t("console.enrollment.registrations.kit.loadingStock")}
          rows={4}
          onRetry={() => void stock.refetch()}
        >
          {branches.length === 0 ? (
            <Notice kind="info">{t("console.enrollment.registrations.kit.noStock")}</Notice>
          ) : (
            <OverlayForm
              className="space-y-5"
              id={FORM_ID}
              isDirty={draft.total > 0 && !handOut.isPending}
              onSubmit={() => void submit()}
            >
              {branches.length > 1 ? (
                <SelectField
                  isRequired
                  label={scopeLabel("branch")}
                  options={branches.map((b) => ({ id: b.scopeId, label: b.name }))}
                  value={scopeId}
                  onChange={(id) => {
                    setPicked(id);
                    setTyped({});
                  }}
                />
              ) : (
                <p className="type-small text-muted">
                  {t("console.enrollment.registrations.kit.from", { branch: branch?.name ?? "" })}
                </p>
              )}
              <ul className="m-0 list-none divide-y divide-separator p-0">
                {shelf.map((item) => (
                  <ShelfRow
                    key={item.key}
                    disabled={handOut.isPending}
                    item={item}
                    problem={draft.problems[item.key]}
                    value={typed[item.key] ?? ""}
                    onChange={(v) => setTyped((prev) => ({ ...prev, [item.key]: v }))}
                  />
                ))}
              </ul>
              <TextField fullWidth value={note} onChange={setNote}>
                <Label>{t("console.enrollment.registrations.kit.note")}</Label>
                <Input
                  autoComplete="off"
                  maxLength={200}
                  placeholder={t("console.enrollment.registrations.kit.notePlaceholder")}
                />
              </TextField>
              <div className="space-y-1" role="status">
                <p className="type-small font-medium">
                  {draft.total > 0
                    ? t("console.enrollment.registrations.kit.summaryFrom", {
                        count: draft.total,
                        branch: branch?.name ?? "",
                      })
                    : t("console.enrollment.registrations.kit.pick")}
                </p>
                {draft.tooManyLines ? (
                  <p className="type-small text-danger" role="alert">
                    {t("console.enrollment.registrations.kit.tooManyLines", {
                      count: MAX_KIT_LINES,
                    })}
                  </p>
                ) : null}
                <p className="type-small text-muted">
                  {t("console.enrollment.registrations.kit.consequence")}
                </p>
              </div>
            </OverlayForm>
          )}
        </PageState>
      )}
    </ResourceDrawer>
  );
}

/** One item on the shelf with its quantity box (labelled with the item, its size and the shelf). */
function ShelfRow({
  item,
  value,
  problem,
  disabled,
  onChange,
}: {
  item: ShelfItem;
  value: string;
  problem: "notWhole" | "tooMany" | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const name = item.variant
    ? `${item.productName} · ${t("console.enrollment.registrations.kit.size", { size: item.variant })}`
    : item.productName;
  const problemId = `kit-problem-${item.key.replace(/\W/g, "-")}`;
  return (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <span className="min-w-0">
        <span className="type-small block font-medium [overflow-wrap:anywhere]">{name}</span>
        <span className="type-small block text-muted">
          {t("console.enrollment.registrations.kit.onShelf", { count: item.onHand })}
          {item.low ? ` · ${t("console.enrollment.registrations.kit.low")}` : ""}
        </span>
        {problem ? (
          <span className="type-small block text-danger" id={problemId} role="alert">
            {problem === "notWhole"
              ? t("console.enrollment.registrations.kit.problem.notWhole")
              : t("console.enrollment.registrations.kit.problem.tooMany", { max: item.max })}
          </span>
        ) : null}
      </span>
      <TextField
        aria-label={t("console.enrollment.registrations.kit.quantityOf", { item: name })}
        className="w-24 shrink-0"
        isDisabled={disabled}
        isInvalid={problem !== undefined}
        value={value}
        onChange={onChange}
      >
        <Input
          aria-describedby={problem ? problemId : undefined}
          autoComplete="off"
          inputMode="numeric"
          placeholder="0"
        />
      </TextField>
    </li>
  );
}
