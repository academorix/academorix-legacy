import type { WebsiteLocale, WebsitePromotion } from "@academorix/api";
import {
  useApproveWebsiteCatalogueVersion,
  useApproveWebsitePromotion,
  useRejectWebsiteCatalogueVersion,
  useRejectWebsitePromotion,
  useSupportSession,
  useWebsiteCatalogue,
  useWebsiteCatalogueChecks,
  useWebsiteCatalogueDiff,
  useWebsiteCatalogueVersion,
  useWebsitePromotions,
} from "@academorix/api/react";
import {
  CircleCheck,
  CircleExclamation,
  Lock,
  Megaphone,
  ShieldKeyhole,
  Tag,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Chip, ListBox, Tabs } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import {
  buildQueue,
  checksSummary,
  priceRows,
  type KeyWords,
  priceValueText,
  promotionChecks,
  promotionDiff,
  relativeAge,
  type PriceItem,
  type PromotionField,
  type PromotionItem,
  type QueueItem,
  type QueueTab,
} from "@/lib/website/approvals";
import { approvalsStrings } from "@/lib/website/approvals-strings";
import {
  dubaiDateTime,
  dubaiDayTime,
  LOCALE_NATIVE_NAME,
  minorAmountText,
  PROMOTION_KIND_KEY,
  wireLanguage,
} from "@/lib/website/format";
import { catalogueWordStrings } from "@/lib/website/catalogue-words";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import { humanId, planName } from "@/lib/website/names";
import { readBook } from "@/lib/website/prices";
import { useOperatorNames } from "@/lib/website/operator-names";
import { PageHeader, StatusNote, Loading } from "@/ui";

import {
  ApprovalDialog,
  DiffTable,
  FrameEmpty,
  FrameError,
  FrameNoPermission,
  isNoPermission,
  LocaleTabs,
  PromotionStateChip,
  QueryGate,
  toastDone,
  VersionStateChip,
  type DiffRow,
} from "./ui";

/*
 * Website > Approvals (board OpsApprovals): the second operator's queue for promotions and price
 * changes. "Waiting for me", "I asked" and "Decided"; what changes (before and after); approve,
 * or reject with a reason; "Confirm it's you" is asked by the HTTP client on approve, then the
 * same request repeats. The asker's own request is locked ("Needs someone else").
 *
 * Whether the viewer may decide is the server's answer (`canApprove`); this screen only shows
 * or hides the buttons by it. Without the roster capability `website` the whole screen is the
 * board's "no permission" state (the sidebar shows a lock).
 */
export function WebsiteApprovalsScreen() {
  const w = useWebsiteT(approvalsStrings);
  const session = useSupportSession();
  const promotions = useWebsitePromotions();
  const catalogue = useWebsiteCatalogue();
  const header = (badge?: ReactNode) => (
    <PageHeader badge={badge} description={w("description")} title={w("title")} />
  );

  if (session.isPending)
    return (
      <Frame header={header()}>
        <Loading rows={5} />
      </Frame>
    );
  // No `website` capability: the board's "no permission" state (the server would answer the same).
  if (session.data && !session.data.capabilities.includes("website"))
    return (
      <Frame header={header()}>
        <FrameNoPermission />
      </Frame>
    );
  const failed = promotions.isError ? promotions : catalogue.isError ? catalogue : null;
  if (failed)
    return (
      <Frame header={header()}>
        {isNoPermission(failed.error) ? (
          <FrameNoPermission />
        ) : (
          <FrameError
            error={failed.error}
            what={w("queueWhat")}
            onRetry={() => {
              void promotions.refetch();
              void catalogue.refetch();
            }}
          />
        )}
      </Frame>
    );
  if (!promotions.data || !catalogue.data)
    return (
      <Frame header={header()}>
        <Loading rows={5} />
      </Frame>
    );
  return (
    <Board
      canEditCatalogue={catalogue.data.canEdit}
      canEditPromotions={promotions.data.canEdit}
      inForceVersion={catalogue.data.inForce.version}
      promotions={promotions.data.promotions}
      versions={catalogue.data.versions}
    />
  );
}

function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-6">
      {header}
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The board                                                                                  */
/* ------------------------------------------------------------------------------------------ */

function Board({
  promotions,
  versions,
  canEditPromotions,
  canEditCatalogue,
  inForceVersion,
}: {
  promotions: readonly WebsitePromotion[];
  versions: Parameters<typeof buildQueue>[0]["versions"];
  canEditPromotions: boolean;
  canEditCatalogue: boolean;
  inForceVersion: number;
}) {
  const w = useWebsiteT(approvalsStrings);
  const queue = useMemo(
    () => buildQueue({ promotions, versions, canEditPromotions, canEditCatalogue }),
    [promotions, versions, canEditPromotions, canEditCatalogue],
  );
  const [tab, setTab] = useState<QueueTab>("waiting");
  const [pick, setPick] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const items = queue[tab];
  const current = items.find((i) => i.id === pick) ?? items[0] ?? null;
  const waiting = queue.waiting.length;

  return (
    <div className="space-y-6">
      <PageHeader
        badge={
          waiting > 0 ? (
            <ToneChip
              icon={CircleExclamation}
              label={w("waitingBadge", { count: waiting })}
              tone="warning"
            />
          ) : null
        }
        description={w("description")}
        title={w("title")}
      />
      {notice ? (
        <StatusNote
          body={undefined}
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={notice}
        />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section
            aria-label={w("queueTitle")}
            className="space-y-3 rounded-surface border border-separator bg-surface p-3"
          >
            <Tabs
              selectedKey={tab}
              onSelectionChange={(k) => {
                setTab(String(k) as QueueTab);
                setPick(null);
                setNotice(null);
              }}
            >
              <Tabs.ListContainer>
                <Tabs.List aria-label={w("queueTitle")}>
                  <Tabs.Tab className="whitespace-nowrap" id="waiting">
                    {w("tabWaiting")} <Count n={queue.waiting.length} />
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className="whitespace-nowrap" id="asked">
                    {w("tabAsked")} <Count n={queue.asked.length} />
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab className="whitespace-nowrap" id="decided">
                    {w("tabDecided")}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
            {items.length === 0 ? (
              <p className="px-1 py-3 text-sm text-muted">
                {tab === "decided"
                  ? w("emptyDecided")
                  : tab === "asked"
                    ? w("emptyAskedTab")
                    : w("emptyList")}
              </p>
            ) : (
              <ListBox
                aria-label={w("queueTitle")}
                className="[&>*+*]:mt-2"
                disallowEmptySelection
                selectedKeys={current ? [current.id] : []}
                selectionMode="single"
                onSelectionChange={(keys) => {
                  const id = [...keys][0];
                  if (id === undefined) return;
                  setPick(String(id));
                  setNotice(null);
                }}
              >
                {items.map((item) => (
                  <QueueRow key={item.id} item={item} tab={tab} />
                ))}
              </ListBox>
            )}
          </section>
          <HowApprovalWorks />
        </div>
        <div className="min-w-0">
          {current ? (
            <Detail
              key={current.id}
              inForceVersion={inForceVersion}
              item={current}
              onDecided={(message) => {
                setNotice(message);
                toastDone(message);
                setPick(null);
              }}
            />
          ) : tab === "waiting" ? (
            <section className="rounded-surface border border-separator bg-surface p-6">
              <FrameEmpty
                action={
                  queue.asked.length > 0 ? (
                    <Button size="sm" variant="secondary" onPress={() => setTab("asked")}>
                      {w("showAsked")}
                    </Button>
                  ) : undefined
                }
                body={
                  queue.asked.length > 0
                    ? `${w("emptyBody")} ${w("emptyAsked", { count: queue.asked.length })}`
                    : w("emptyBody")
                }
                icon={<CircleCheck aria-hidden className="size-6 text-success" />}
                title={w("emptyTitle")}
              />
            </section>
          ) : (
            <section className="rounded-surface border border-separator bg-surface p-6">
              <p className="text-sm text-muted">{w("pickOne")}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Count({ n }: { n: number }) {
  return (
    <Chip className="ms-1 tabular-nums" size="sm" variant="soft">
      {n}
    </Chip>
  );
}

function HowApprovalWorks() {
  const w = useWebsiteT(approvalsStrings);
  return (
    <section
      aria-label={w("howTitle")}
      className="space-y-2 rounded-surface border border-separator bg-surface p-4"
    >
      <h2 className="font-heading text-base font-bold uppercase">{w("howTitle")}</h2>
      <ul className="space-y-1.5 text-sm text-muted">
        {(["how1", "how2", "how3", "how4"] as const).map((k) => (
          <li key={k} className="flex items-start gap-2">
            <ShieldKeyhole aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{w(k)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* A queue row                                                                                */
/* ------------------------------------------------------------------------------------------ */

function itemTitle(
  item: QueueItem,
  w: ReturnType<typeof useWebsiteT<keyof (typeof approvalsStrings)["en"]>>,
): string {
  return item.kind === "promotion"
    ? item.promotion.name
    : w("catalogueVersion", { version: item.version.version });
}

function itemKindWord(
  item: QueueItem,
  w: ReturnType<typeof useWebsiteT<keyof (typeof approvalsStrings)["en"]>>,
): string {
  if (item.kind === "price") return w("kindPrice");
  return item.previous ? w("kindPromoChange") : w("kindPromoNew");
}

function useAskedLine(item: QueueItem, tab: QueueTab): string {
  const w = useWebsiteT(approvalsStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const kind = itemKindWord(item, w);
  const when = dubaiDayTime(item.at, formatLocale);
  if (tab === "decided") return w("decidedLine", { kind, when });
  return item.mine
    ? w("askedByYou", { kind, when })
    : w("askedBy", {
        kind,
        name: (item.by ? names[item.by] : undefined) ?? w("anotherOperator"),
        when,
      });
}

function QueueRow({ item, tab }: { item: QueueItem; tab: QueueTab }) {
  const w = useWebsiteT(approvalsStrings);
  const { formatLocale } = useI18n();
  const [now] = useState(() => Date.now());
  const title = itemTitle(item, w);
  const line = useAskedLine(item, tab);
  const Icon = item.kind === "price" ? Tag : Megaphone;
  return (
    <ListBox.Item
      aria-label={w("openRequest", { name: title })}
      className="h-auto min-w-0 items-start gap-3 whitespace-normal border border-transparent p-3 text-start data-[selected=true]:border-mark data-[selected=true]:bg-surface-secondary"
      id={item.id}
      textValue={title}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="block font-medium [overflow-wrap:anywhere]" dir="auto">
          {title}
        </span>
        <span className="block text-xs text-muted">{line}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          <RowChips item={item} tab={tab} />
        </span>
      </span>
      {tab === "decided" ? null : (
        <span className="shrink-0 text-xs text-muted tabular-nums">
          {relativeAge(item.at, now, formatLocale)}
        </span>
      )}
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );
}

function RowChips({ item, tab }: { item: QueueItem; tab: QueueTab }) {
  const w = useWebsiteT(approvalsStrings);
  if (tab === "decided")
    return item.kind === "promotion" ? (
      <PromotionStateChip state={item.promotion.shownState} />
    ) : (
      <VersionStateChip state={item.version.shownState} />
    );
  if (item.canDecide)
    return (
      <>
        <ToneChip icon={Lock} label={w("stateWaitingForYou")} tone="warning" />
        {item.kind === "price" ? (
          <ToneChip icon={ShieldKeyhole} label={w("confirmNeeded")} tone="default" />
        ) : null}
      </>
    );
  return item.mine ? (
    <ToneChip icon={Lock} label={w("stateNeedsSomeone")} tone="default" />
  ) : (
    <ToneChip icon={Lock} label={w("stateWaiting")} tone="default" />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The request, in full                                                                       */
/* ------------------------------------------------------------------------------------------ */

type Dialog = "approve" | "reject" | "withdraw" | null;

function Detail({
  item,
  inForceVersion,
  onDecided,
}: {
  item: QueueItem;
  inForceVersion: number;
  onDecided: (message: string) => void;
}) {
  const w = useWebsiteT(approvalsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const [dialog, setDialog] = useState<Dialog>(null);
  const decision = useDecision(item);
  const title = itemTitle(item, w);
  const asker = (item.by ? names[item.by] : undefined) ?? w("anotherOperator");
  const submitted =
    item.kind === "promotion"
      ? item.promotion.state === "submitted"
      : item.version.state === "submitted";

  const close = () => {
    setDialog(null);
    decision.reset();
  };
  const done = (message: string) => {
    close();
    onDecided(message);
  };

  return (
    <section
      aria-label={title}
      className="space-y-5 rounded-surface border border-separator bg-surface p-4 sm:p-5"
    >
      {item.kind === "promotion" ? <PromotionHead item={item} /> : <PriceHead item={item} />}
      {submitted ? (
        <p className="text-sm text-muted" dir="auto">
          {item.mine
            ? w("askedOnYou", { when: dubaiDayTime(item.at, formatLocale) })
            : w("askedOn", { name: asker, when: dubaiDayTime(item.at, formatLocale) })}
        </p>
      ) : null}
      {item.kind === "promotion" ? (
        <PromotionBody item={item} />
      ) : (
        <PriceBody inForceVersion={inForceVersion} item={item} />
      )}
      {submitted ? (
        item.canDecide ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
            <p className="flex items-center gap-2 text-xs text-muted">
              <Lock aria-hidden className="size-3.5" />
              {c("recordedWithName")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger-soft" onPress={() => setDialog("reject")}>
                {w("rejectWithReason")}
              </Button>
              <Button variant="primary" onPress={() => setDialog("approve")}>
                <CircleCheck aria-hidden className="size-4" />
                {w("approveWithConfirm")}
              </Button>
            </div>
          </div>
        ) : item.mine ? (
          <div className="space-y-3 border-t border-separator pt-4">
            <StatusNote
              body={w("mineBody")}
              icon={<Lock aria-hidden className="size-4" />}
              title={w("mineTitle")}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onPress={() => setDialog("withdraw")}>
                {w("withdraw")}
              </Button>
              <Button isDisabled variant="primary">
                {w("approveWithConfirm")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="border-t border-separator pt-4">
            <StatusNote
              body={w("needsRoleBody")}
              icon={<Lock aria-hidden className="size-4" />}
              title={w("needsRoleTitle")}
            />
          </div>
        )
      ) : (
        <Decision item={item} />
      )}
      {dialog === "approve" ? (
        <ApprovalDialog
          body={item.kind === "price" ? w("approvePriceBody") : undefined}
          error={decision.approveError}
          isOpen
          isPending={decision.pending}
          mode="approve"
          subject={title}
          onClose={close}
          onConfirm={(reason) =>
            decision.approve(reason, () => done(w("approvedDone", { name: title })))
          }
        />
      ) : null}
      {dialog === "reject" ? (
        <ApprovalDialog
          body={w("rejectBodyNamed", { name: asker })}
          error={decision.rejectError}
          isOpen
          isPending={decision.pending}
          mode="reject"
          subject={title}
          onClose={close}
          onConfirm={(reason) =>
            decision.reject(reason, () => done(w("rejectedDone", { name: title })))
          }
        />
      ) : null}
      {dialog === "withdraw" ? (
        <ApprovalDialog
          body={w("withdrawBody")}
          confirmLabel={w("withdrawConfirm")}
          error={decision.rejectError}
          isOpen
          isPending={decision.pending}
          mode="reject"
          subject={title}
          title={w("withdrawTitle")}
          onClose={close}
          onConfirm={(reason) =>
            decision.reject(reason, () => done(w("withdrawnDone", { name: title })))
          }
        />
      ) : null}
    </section>
  );
}

/** The four writes behind approve and reject, for a promotion or a price version. */
function useDecision(item: QueueItem) {
  const ap = useApproveWebsitePromotion();
  const rp = useRejectWebsitePromotion();
  const av = useApproveWebsiteCatalogueVersion();
  const rv = useRejectWebsiteCatalogueVersion();
  return {
    pending: ap.isPending || rp.isPending || av.isPending || rv.isPending,
    approveError: item.kind === "promotion" ? ap.error : av.error,
    rejectError: item.kind === "promotion" ? rp.error : rv.error,
    approve(reason: string, onSuccess: () => void) {
      if (item.kind === "promotion") ap.mutate({ id: item.promotion.id, reason }, { onSuccess });
      else av.mutate({ version: item.version.version, reason }, { onSuccess });
    },
    reject(reason: string, onSuccess: () => void) {
      if (item.kind === "promotion") rp.mutate({ id: item.promotion.id, reason }, { onSuccess });
      else rv.mutate({ version: item.version.version, reason }, { onSuccess });
    },
    reset() {
      ap.reset();
      rp.reset();
      av.reset();
      rv.reset();
    },
  };
}

/** A decided request: what was decided, by whom, and the reason when it was rejected. */
function Decision({ item }: { item: QueueItem }) {
  const w = useWebsiteT(approvalsStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const rejected =
    item.kind === "promotion"
      ? item.promotion.state === "rejected"
      : item.version.state === "rejected";
  const reason =
    item.kind === "promotion" ? item.promotion.rejectionReason : item.version.rejectionReason;
  const approvedBy =
    item.kind === "promotion" ? item.promotion.approvedBy : item.version.approvedBy;
  return (
    <div className="space-y-1 border-t border-separator pt-4 text-sm">
      {rejected ? (
        <>
          <p className="font-medium">{w("decidedRejected")}</p>
          {reason ? (
            <p className="text-muted" dir="auto">
              {w("rejectionReason")}: {reason}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p className="font-medium">
            {w("decidedApproved", { when: dubaiDateTime(item.at, formatLocale) })}
          </p>
          {approvedBy ? (
            <p className="text-muted">
              {w("decidedByWho", { name: names[approvedBy] ?? w("anotherOperator") })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* A promotion                                                                                */
/* ------------------------------------------------------------------------------------------ */

function targetsText(t: WebsitePromotion["targets"], all: string): string {
  if (t.mode === "all") return all;
  const list = t.mode === "groups" ? t.groups : t.paths;
  return list.length ? list.join(", ") : all;
}

function PromotionHead({ item }: { item: PromotionItem }) {
  const w = useWebsiteT(approvalsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const p = item.promotion;
  const schedule =
    p.startsAt && p.endsAt
      ? w("scheduleFromTo", {
          from: dubaiDateTime(p.startsAt, formatLocale),
          to: dubaiDateTime(p.endsAt, formatLocale),
        })
      : p.startsAt
        ? w("scheduleFrom", { from: dubaiDateTime(p.startsAt, formatLocale) })
        : p.endsAt
          ? w("scheduleTo", { to: dubaiDateTime(p.endsAt, formatLocale) })
          : w("scheduleOpen");
  return (
    <header className="space-y-2">
      <h2 className="font-heading text-xl font-bold [overflow-wrap:anywhere]" dir="auto">
        {p.name}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <ToneChip icon={Megaphone} label={c(PROMOTION_KIND_KEY[p.kind])} tone="default" />
        <PromotionStateChip state={p.shownState} />
        <span className="text-xs text-muted" dir="auto">
          {targetsText(p.targets, w("targetAll"))} · {schedule} ·{" "}
          {w("revision", { revision: p.revision })}
        </span>
      </div>
    </header>
  );
}

function PromotionBody({ item }: { item: PromotionItem }) {
  const w = useWebsiteT(approvalsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale, locale } = useI18n();
  const p = item.promotion;
  const diff = useMemo(() => promotionDiff(item.previous, p), [item.previous, p]);
  const checks = promotionChecks(p);

  const fieldName = (f: PromotionField): string =>
    ({
      name: w("fieldName"),
      kind: w("fieldKind"),
      linkHref: w("fieldLink"),
      targets: w("fieldPages"),
      startsAt: w("fieldStarts"),
      endsAt: w("fieldEnds"),
      priority: w("fieldPriority"),
      liveSource: w("fieldLiveNumber"),
      tag: w("fieldTag"),
      text: w("fieldText"),
      linkLabel: w("fieldLinkLabel"),
      dismissLabel: w("fieldDismiss"),
    })[f];
  const show = (f: PromotionField, v: unknown): ReactNode => {
    if (v === null || v === undefined || v === "") return null;
    switch (f) {
      case "startsAt":
      case "endsAt":
        return dubaiDateTime(String(v), formatLocale);
      case "targets":
        return targetsText(v as WebsitePromotion["targets"], w("targetAll"));
      case "kind":
        return c(PROMOTION_KIND_KEY[v as WebsitePromotion["kind"]]);
      case "liveSource":
        return w("liveSourceFounding");
      default:
        return String(v);
    }
  };
  const rows: DiffRow[] = diff.changes.map((ch) => ({
    id: ch.id,
    label: ch.locale
      ? w("fieldLocale", { language: LOCALE_NATIVE_NAME[ch.locale], field: fieldName(ch.field) })
      : fieldName(ch.field),
    before: show(ch.field, ch.before),
    after: show(ch.field, ch.after),
    locale: ch.locale,
  }));
  const unchanged = diff.unchanged.map(fieldName).join(", ");
  const [previewLocale, setPreviewLocale] = useState<WebsiteLocale>(wireLanguage(locale));

  return (
    <>
      {item.previous ? null : <p className="text-xs text-muted">{w("newPromotionNote")}</p>}
      <DiffTable
        caption={w("diffCaption", { name: p.name })}
        rows={rows}
        unchanged={unchanged || undefined}
      />
      <div className="space-y-2">
        <LocaleTabs missing={p.missingLocales} value={previewLocale} onChange={setPreviewLocale}>
          {(l) => (
            <div className="grid gap-3 sm:grid-cols-2">
              <Preview
                copy={item.previous?.copy[l] ?? null}
                fallback={w("readsNothing")}
                heading={w("readsNow")}
              />
              <Preview
                copy={p.copy[l] ?? null}
                fallback={w("readsNothing")}
                heading={w("readsNext")}
              />
            </div>
          )}
        </LocaleTabs>
      </div>
      <CheckList
        checks={checks.map((ch) => ({
          id: ch.id,
          ok: ch.ok,
          text:
            ch.id === "words"
              ? ch.ok
                ? w("checkWords")
                : w("checkWordsFail", {
                    languages: p.missingLocales.map((l) => LOCALE_NATIVE_NAME[l]).join(", "),
                  })
              : ch.id === "clash"
                ? ch.ok
                  ? w("checkClash")
                  : w("checkClashFail")
                : ch.ok
                  ? w("checkPrice")
                  : w("checkPriceFail"),
        }))}
      />
    </>
  );
}

/** The tag (lime) and the sentence of one language, as the visitor reads it. Placeholders stay as typed. */
function Preview({
  copy,
  heading,
  fallback,
}: {
  copy: { tag?: string; text?: string } | null;
  heading: string;
  fallback: string;
}) {
  const has = copy && (copy.tag || copy.text);
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase text-muted">{heading}</p>
      <div className="flex items-center gap-3 rounded-control border border-separator bg-surface-secondary px-3 py-2.5 text-sm">
        {has ? (
          <>
            {copy.tag ? (
              <span className="shrink-0 rounded-control bg-accent px-2 py-0.5 text-xs font-bold text-accent-foreground">
                {copy.tag}
              </span>
            ) : null}
            <span className="min-w-0 [overflow-wrap:anywhere]">{copy.text}</span>
          </>
        ) : (
          <span className="text-muted">{fallback}</span>
        )}
      </div>
    </div>
  );
}

/** A list of checks: an icon and a word (Pass / Check) with the sentence, never colour alone. */
function CheckList({ checks }: { checks: readonly { id: string; ok: boolean; text: string }[] }) {
  const w = useWebsiteT(approvalsStrings);
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-medium uppercase text-muted">{w("checkedTitle")}</h3>
      <ul className="space-y-1.5">
        {checks.map((ch) => (
          <li key={ch.id} className="flex items-start gap-2 text-sm">
            <ToneChip
              icon={ch.ok ? CircleCheck : TriangleExclamation}
              label={ch.ok ? w("checkPass") : w("checkFail")}
              tone={ch.ok ? "success" : "warning"}
            />
            <span className="pt-0.5">{ch.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* A price change                                                                             */
/* ------------------------------------------------------------------------------------------ */

function PriceHead({ item }: { item: PriceItem }) {
  const w = useWebsiteT(approvalsStrings);
  const { formatLocale } = useI18n();
  const v = item.version;
  return (
    <header className="space-y-2">
      <h2 className="font-heading text-xl font-bold">
        {w("catalogueVersion", { version: v.version })}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <ToneChip icon={Tag} label={w("kindPrice")} tone="default" />
        <VersionStateChip state={v.shownState} />
        <span className="text-xs text-muted">
          {v.effectiveAt
            ? w("takesEffect", { when: dubaiDateTime(v.effectiveAt, formatLocale) })
            : w("noEffectiveDate")}
        </span>
      </div>
    </header>
  );
}

/** The words a price key is read with: the plan and add-on names, then en / ar words for the rest. */
function useKeyWords(content: unknown): KeyWords {
  const k = useWebsiteT(catalogueWordStrings);
  const book = useMemo(() => readBook(content), [content]);
  return useMemo(
    () => ({
      word: (segment) =>
        Object.hasOwn(catalogueWordStrings.en, segment) ? k(segment as never) : undefined,
      plan: planName,
      addOn: (id) => book?.addOns[id]?.name || humanId(id),
    }),
    [k, book],
  );
}

function PriceBody({ item, inForceVersion }: { item: PriceItem; inForceVersion: number }) {
  const w = useWebsiteT(approvalsStrings);
  const { locale } = useI18n();
  const version = item.version.version;
  const diff = useWebsiteCatalogueDiff({ version });
  const checks = useWebsiteCatalogueChecks({ version });
  const detail = useWebsiteCatalogueVersion(version);
  const keyWords = useKeyWords(detail.data?.content);
  const liveVersion = diff.data?.against.version ?? inForceVersion;
  return (
    <>
      <QueryGate
        isEmpty={(d) => d.changes.length === 0}
        empty={<p className="text-sm text-muted">{w("priceNone")}</p>}
        query={diff}
        rows={3}
        what={w("changesWhat")}
      >
        {(d) => {
          const money = (minor: number, currency: "AED" | "SAR" | "USD") =>
            minorAmountText(minor, currency, locale);
          const rows: DiffRow[] = priceRows(d.changes, keyWords).map((r) => ({
            id: r.id,
            label: (
              <span>
                {r.label}
                {r.currency ? <span className="text-muted"> · {r.currency}</span> : null}
              </span>
            ),
            before: priceValueText(r, r.before, money),
            after: priceValueText(r, r.after, money),
          }));
          return (
            <div className="space-y-2">
              <DiffTable
                afterLabel={w("thisVersion", { version })}
                beforeLabel={w("liveVersion", { version: liveVersion })}
                caption={w("priceCaption", { version, live: liveVersion })}
                rows={rows}
              />
              <p className="text-xs text-muted">{w("priceNote")}</p>
            </div>
          );
        }}
      </QueryGate>
      <QueryGate query={checks} rows={2} what={w("checksTitle")}>
        {(ck) => {
          const sum = checksSummary(ck.checks);
          return (
            <div className="space-y-4">
              {ck.subscribersKeep.length > 0 ? (
                <div className="space-y-1">
                  <h3 className="text-xs font-medium uppercase text-muted">
                    {w("subscribersKeep")}
                  </h3>
                  <ul className="space-y-1 text-sm" dir="auto">
                    {ck.subscribersKeep.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="space-y-2">
                <h3 className="text-xs font-medium uppercase text-muted">{w("checksTitle")}</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <ToneChip
                    icon={sum.failing.length === 0 ? CircleCheck : TriangleExclamation}
                    label={w("checksPass", { pass: sum.passing, total: sum.total })}
                    tone={sum.failing.length === 0 ? "success" : "warning"}
                  />
                  {sum.failing.map((f) => (
                    <ToneChip
                      key={f.key}
                      icon={TriangleExclamation}
                      label={f.pending ? `${f.label}: ${w("checksWaiting")}` : f.label}
                      tone="warning"
                    />
                  ))}
                  <Link className="text-sm font-medium text-link" to="/website/prices">
                    {w("detailsOnPrices")}
                  </Link>
                </div>
              </div>
            </div>
          );
        }}
      </QueryGate>
    </>
  );
}
