import { isApiError, type MetaAdsView } from "@academorix/api";
import {
  useChooseMetaAdAccount,
  useConnectMetaAds,
  useDisconnectMetaAds,
  type useMetaAdsConnection,
} from "@academorix/api/react";
import {
  ArrowUpRightFromSquare,
  CircleCheck,
  CircleXmark,
  Clock,
  Lock,
  Picture,
  ShieldCheck,
  TriangleExclamation,
  type CircleInfo,
} from "@gravity-ui/icons";
import { Button, Chip, Link } from "@heroui/react";
import { useEffect, useState } from "react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog, Field } from "../../crud";
import { formatDate } from "../../format";
import { ToneChip, type ChipTone } from "../../tone-chip";
import { ErrorNote, Panel, RowsSkeleton } from "../../ui";
import {
  comingChannels,
  instagramHandle,
  metaCardState,
  metaRefusalWord,
  type MetaCardState,
} from "./ads-model";
import { BoostApprovalPanel } from "./boost-approval-panel";

/*
 * Ads → Channels (board BoostConnect): the Meta card in every state (not connected, connecting on
 * Meta's page, choose the ad account, connected, sign-in expired; disconnect asks first), the rules
 * fixed for every boost, how boosts are approved (round 2: the academy's second-approver setting,
 * `boost-approval-panel.tsx`), and the other channels as Coming (Google Ads, TikTok). The member signs in
 * on Meta's own page in a new tab; this card waits and asks the server again until it comes back.
 * Connected, it names the ad account, the Page and the Page's Instagram account (the server's
 * name-only field, round 2). Every button follows the server's `canManage`; the server refuses the
 * rest.
 */

/** Meta's own Ads Manager, for the academy's account there (opens in a new tab). */
const ADS_MANAGER_URL = "https://adsmanager.facebook.com/";

const STATE_LOOK: Readonly<Record<MetaCardState, { tone: ChipTone; icon: typeof CircleInfo }>> = {
  off: { tone: "default", icon: Clock },
  needs_app: { tone: "default", icon: Lock },
  not_connected: { tone: "default", icon: CircleXmark },
  connecting: { tone: "accent", icon: Clock },
  choose: { tone: "warning", icon: TriangleExclamation },
  connected: { tone: "success", icon: CircleCheck },
  expired: { tone: "danger", icon: TriangleExclamation },
};

export function ChannelsTab({
  query,
  waiting,
  onWaiting,
}: {
  query: ReturnType<typeof useMetaAdsConnection>;
  waiting: boolean;
  onWaiting: (waiting: boolean) => void;
}) {
  const t = useT();
  if (query.isError) return <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <RowsSkeleton label={t("marketing.ads.loading")} rows={4} />;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <MetaCard m={query.data} waiting={waiting} onWaiting={onWaiting} />
      <div className="space-y-5">
        <FixedRules />
        {query.data.boostAvailable ? (
          <BoostApprovalPanel m={query.data} onSaved={() => void query.refetch()} />
        ) : null}
        <OtherChannels />
      </div>
    </div>
  );
}

function MetaCard({
  m,
  waiting,
  onWaiting,
}: {
  m: MetaAdsView;
  waiting: boolean;
  onWaiting: (waiting: boolean) => void;
}) {
  const t = useT();
  const connect = useConnectMetaAds();
  const disconnect = useDisconnectMetaAds();
  const [asking, setAsking] = useState(false);
  const [tab, setTab] = useState<Window | null>(null);
  const state = metaCardState(m, waiting);
  // The sign-in came back (or failed): stop asking every 3 s.
  useEffect(() => {
    if (waiting && state !== "connecting") onWaiting(false);
  }, [waiting, state, onWaiting]);
  const look = STATE_LOOK[state];

  const start = async () => {
    // Opened in the press itself, so the browser lets it open; pointed at Meta once the server answers.
    const opened = window.open("about:blank", "_blank");
    try {
      const r = await connect.mutateAsync({});
      if (opened) {
        opened.opener = null;
        opened.location.replace(r.authorizeUrl);
        setTab(opened);
        onWaiting(true);
      } else window.location.assign(r.authorizeUrl);
    } catch (e) {
      opened?.close();
      notify.apiError(e);
    }
  };
  const stopWaiting = () => {
    tab?.close();
    setTab(null);
    onWaiting(false);
  };

  return (
    <Panel
      action={
        <ToneChip
          icon={look.icon}
          label={t(`marketing.ads.meta.state.${state}`)}
          tone={look.tone}
        />
      }
      description={t("marketing.ads.meta.sub")}
      title={t("marketing.ads.meta.name")}
    >
      <div className="space-y-4">
        {state === "connected" ? (
          <ConnectedFacts m={m} />
        ) : state === "choose" ? (
          <ChooseAccount m={m} />
        ) : (
          <p className="type-small text-muted">{t(`marketing.ads.meta.body.${state}`)}</p>
        )}
        {state === "expired" && m.statusReason ? (
          <p className="type-caption text-muted">{m.statusReason}</p>
        ) : null}
        <p className="type-caption text-muted">{t("marketing.ads.meta.disclaimer")}</p>
        {m.canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {state === "not_connected" ? (
              <Button isPending={connect.isPending} onPress={() => void start()}>
                {t("marketing.ads.meta.connect")}
              </Button>
            ) : null}
            {state === "expired" ? (
              <Button isPending={connect.isPending} onPress={() => void start()}>
                {t("marketing.ads.meta.reconnect")}
              </Button>
            ) : null}
            {state === "connecting" ? (
              <Button variant="secondary" onPress={stopWaiting}>
                {t("marketing.ads.meta.cancel")}
              </Button>
            ) : null}
            {state === "connected" ? (
              <Link
                className="inline-flex items-center gap-1.5 type-small font-medium text-link"
                href={ADS_MANAGER_URL}
                rel="noopener noreferrer"
                target="_blank"
              >
                {t("marketing.ads.meta.adsManager")}
                <Link.Icon className="size-3.5">
                  <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
                </Link.Icon>
              </Link>
            ) : null}
            {state === "connected" || state === "expired" || state === "choose" ? (
              <Button className="ms-auto" variant="danger-soft" onPress={() => setAsking(true)}>
                {t("marketing.ads.meta.disconnect")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("marketing.ads.meta.disconnectTitle"),
          body: t("marketing.ads.meta.disconnectBody"),
          confirmLabel: t("marketing.ads.meta.disconnectConfirm"),
          tone: "danger",
        }}
        onConfirm={async () => {
          try {
            await disconnect.mutateAsync({});
            notify.success(t("marketing.ads.meta.disconnected"));
            setAsking(false);
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setAsking}
      />
    </Panel>
  );
}

function ConnectedFacts({ m }: { m: MetaAdsView }) {
  const t = useT();
  const rows = [
    {
      label: t("marketing.ads.meta.account"),
      value: m.adAccount
        ? t("marketing.ads.meta.accountValue", {
            name: m.adAccount.name,
            masked: m.adAccount.maskedId,
            currency: m.adAccount.currency,
          })
        : "",
    },
    { label: t("marketing.ads.meta.page"), value: m.page?.name ?? "" },
    {
      label: t("marketing.ads.meta.instagram"),
      value: instagramHandle(m) ?? t("marketing.ads.meta.instagramNone"),
    },
    { label: t("marketing.ads.meta.whoPays"), value: t("marketing.ads.meta.whoPaysValue") },
    {
      label: t("marketing.ads.meta.connectedBy"),
      value: m.connectedAt
        ? t("marketing.ads.meta.connectedByValue", {
            name: m.connectedByName,
            date: formatDate(m.connectedAt),
          })
        : m.connectedByName,
    },
    ...(m.accessEndsAt
      ? [
          {
            label: t("marketing.ads.meta.accessEndsLabel"),
            value: t("marketing.ads.meta.accessEnds", { date: formatDate(m.accessEndsAt) }),
          },
        ]
      : []),
  ];
  return (
    <dl className="divide-y divide-separator rounded-surface border border-separator">
      {rows.map((r) => (
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[180px_minmax(0,1fr)]" key={r.label}>
          <dt className="type-small text-muted">{r.label}</dt>
          <dd className="type-small" dir="auto">
            {r.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ChooseAccount({ m }: { m: MetaAdsView }) {
  const t = useT();
  const choose = useChooseMetaAdAccount();
  const [account, setAccount] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async () => {
    if (!account || !page) {
      setProblem(t("marketing.ads.meta.pickBoth"));
      return;
    }
    setProblem(null);
    try {
      await choose.mutateAsync({ accountChoice: account, pageChoice: page, version: m.version });
      notify.success(t("marketing.ads.meta.chosen"));
    } catch (e) {
      const word = isApiError(e) ? metaRefusalWord(e.code) : null;
      if (word === "in_use") setProblem(t("marketing.ads.meta.return.in_use"));
      else notify.apiError(e);
    }
  };
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">{t("marketing.ads.meta.body.choose")}</p>
      <Field
        field={{
          name: "account",
          label: t("marketing.ads.meta.chooseAccount"),
          kind: "select",
          required: true,
          options: m.accounts
            .filter((a) => a.active)
            .map((a) => ({
              id: a.choice,
              label: t("marketing.ads.meta.accountValue", {
                name: a.name,
                masked: a.maskedId ?? "",
                currency: a.currency ?? "",
              }),
            })),
        }}
        value={account}
        onBlur={() => undefined}
        onChange={(v) => setAccount(typeof v === "string" && v ? v : null)}
      />
      {m.accounts.some((a) => !a.active) ? (
        <p className="type-caption text-muted">{t("marketing.ads.meta.inactiveHint")}</p>
      ) : null}
      <Field
        field={{
          name: "page",
          label: t("marketing.ads.meta.choosePage"),
          kind: "select",
          required: true,
          options: m.pages.map((p) => ({ id: p.choice, label: p.name })),
        }}
        value={page}
        onBlur={() => undefined}
        onChange={(v) => setPage(typeof v === "string" && v ? v : null)}
      />
      {problem ? (
        <Notice kind="warning" role="alert">
          {problem}
        </Notice>
      ) : null}
      {m.canManage ? (
        <Button isPending={choose.isPending} onPress={() => void submit()}>
          {t("marketing.ads.meta.choose")}
        </Button>
      ) : null}
    </div>
  );
}

// Approval is no longer fixed (round 2): the academy chooses it in the Approval panel below.
const RULES: readonly { id: "under18" | "consent"; icon: typeof CircleInfo }[] = [
  { id: "under18", icon: ShieldCheck },
  { id: "consent", icon: Picture },
];

function FixedRules() {
  const t = useT();
  return (
    <Panel
      action={<ToneChip icon={Lock} label={t("marketing.ads.rules.chip")} tone="default" />}
      title={t("marketing.ads.rules.title")}
    >
      <ul className="space-y-3">
        {RULES.map((r) => (
          <li className="flex gap-3" key={r.id}>
            <r.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>
              <span className="type-small block font-semibold">
                {t(`marketing.ads.rules.${r.id}Title`)}
              </span>
              <span className="type-small block text-muted">
                {t(`marketing.ads.rules.${r.id}Body`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function OtherChannels() {
  const t = useT();
  return (
    <Panel title={t("marketing.ads.channels.otherTitle")}>
      <ul className="divide-y divide-separator">
        {comingChannels().map((c) => (
          <li className="flex items-center justify-between gap-3 py-2.5" key={c.id}>
            <span className="type-small font-medium">{t(`marketing.ads.channels.${c.id}`)}</span>
            <Chip size="sm" variant="soft">
              <Clock aria-hidden className="size-3" />
              <Chip.Label>{t("marketing.ads.channels.coming")}</Chip.Label>
            </Chip>
          </li>
        ))}
      </ul>
      <p className="type-caption mt-3 text-muted">{t("marketing.ads.channels.note")}</p>
    </Panel>
  );
}
