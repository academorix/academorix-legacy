import type {
  BoundDevice,
  BoundDevices,
  OversightSession,
  RebindRequest,
} from "@academorix/oversight-api";
import {
  useApproveRebind,
  useBoundDevices,
  useIntentKey,
  useRequestRebind,
} from "@academorix/oversight-api/react";
import { Ellipsis, Plus } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useState } from "react";

import { BindDeviceSheet } from "@/components/presence/bind-device-sheet";
import { useThisDevice } from "@/components/presence/use-presence";
import { QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { MenuButton } from "@/components/menu-button/menu-button";
import { OverlayCancel, OverlayConfirm, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { Block, StateChip, useSettingsStack, type StateTone } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  canRequestRebind,
  ownDevices,
  REBIND_REASONS,
  rebindsToDecide,
} from "@/functions/bound-devices.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings, Devices: the phones and browsers bound to this account for the proof of presence (PRESENCE-AND-PROOF.md
 * section 1). A bound device is a NAME and a KEY ID: no face, no fingerprint and no key is shown, kept or asked for.
 * What is here: your own devices (and which is this browser), binding this browser (a step-up, a simulated key in
 * this build), asking to be bound again after a new phone or changed biometrics, and, for an official who reviews
 * visits, the rebinds waiting for them and the devices of the officials their reach meets.
 */

const STATE_TONE: Record<BoundDevice["state"], StateTone> = {
  active: "done",
  rebind_pending: "waiting",
  ended: "off",
};

function useDeviceColumns(thisId: string | null, withOwner: boolean, now: string) {
  const { t, text } = useI18n();
  const { date, time, ago } = useFmt();
  const columns: SummaryColumn<BoundDevice>[] = [
    {
      id: "name",
      header: t("oversight.devices.bound.col.name"),
      cell: (d) => (
        <span className="block min-w-0 leading-tight">
          <span className="block font-medium">{d.name}</span>
          <span className="block text-xs text-muted">
            {t(`oversight.devices.bound.platform.${d.platform}`)}
            {d.id === thisId ? ` · ${t("oversight.devices.bound.thisBrowser")}` : ""}
          </span>
        </span>
      ),
    },
    ...(withOwner
      ? [
          {
            id: "owner",
            header: t("oversight.devices.bound.col.owner"),
            cell: (d: BoundDevice) => text(d.owner.name),
          },
        ]
      : []),
    {
      id: "state",
      header: t("oversight.devices.bound.col.state"),
      cell: (d) => (
        <StateChip
          label={t(`oversight.devices.bound.state.${d.state}`)}
          tone={STATE_TONE[d.state]}
        />
      ),
    },
    {
      id: "attestation",
      header: t("oversight.devices.bound.col.attestation"),
      cell: (d) => t(`oversight.devices.bound.attestation.${d.attestation}`),
    },
    {
      id: "bound",
      header: t("oversight.devices.bound.col.bound"),
      cell: (d) => date(d.boundAt),
    },
    {
      id: "last",
      header: t("oversight.devices.bound.col.last"),
      cell: (d) =>
        d.lastUsedAt ? (
          <span title={`${date(d.lastUsedAt)} ${time(d.lastUsedAt)}`}>
            {ago(d.lastUsedAt, now)}
          </span>
        ) : (
          <span className="text-muted">{t("oversight.devices.bound.neverUsed")}</span>
        ),
    },
  ];
  return columns;
}

/** Asking a manager to bind this device again: a new phone, changed biometrics, a lost phone. */
function RebindSheet({ device, onClose }: { device: BoundDevice; onClose: () => void }) {
  const { t } = useI18n();
  const request = useRequestRebind();
  const intent = useIntentKey();
  const fail = useWriteFail("oversight.devices.refused.");
  const [reason, setReason] = useState<RebindRequest["reason"] | null>(null);
  const [missing, setMissing] = useState(false);

  const send = () => {
    if (!reason) return setMissing(true);
    request.mutate(
      { deviceId: device.id, reason },
      {
        intentKey: intent,
        onSuccess: () => {
          intent.renew();
          notify.success(t("oversight.devices.bound.rebind.done"));
          onClose();
        },
        onError: (error) => void fail(error),
      },
    );
  };

  return (
    <OverlaySheet
      dirty={reason !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={request.isPending} size="sm" variant="primary" onPress={send}>
            {t("oversight.devices.bound.rebind.send")}
          </Button>
        </>
      }
      kicker={device.name}
      level={1}
      title={t("oversight.devices.bound.rebind.title")}
      width="narrow"
      onBack={onClose}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("oversight.devices.bound.rebind.why")}</p>
        <Picker
          isRequired
          errorMessage={t("oversight.devices.bound.rebind.reasonNeeded")}
          isInvalid={missing}
          label={t("oversight.devices.bound.rebind.reason")}
          options={REBIND_REASONS.map((id) => ({
            id,
            label: t(`oversight.devices.bound.rebind.reason.${id}`),
          }))}
          value={reason}
          onChange={(id) => {
            setReason(REBIND_REASONS.find((r) => r === id) ?? null);
            setMissing(false);
          }}
        />
      </div>
    </OverlaySheet>
  );
}

type Decision = { request: RebindRequest; decision: "approve" | "decline" } | null;

function RebindWho({ request }: { request: RebindRequest }) {
  const { text } = useI18n();
  return (
    <span className="block leading-tight">
      <span className="block font-medium">{text(request.official.name)}</span>
      <span className="block text-xs text-muted">{request.device.name}</span>
    </span>
  );
}
const rebindWhoOf = (r: RebindRequest) => <RebindWho request={r} />;

function RebindActions({
  request,
  onDecide,
}: {
  request: RebindRequest;
  onDecide: (ask: NonNullable<Decision>) => void;
}) {
  const { t, text } = useI18n();
  return (
    <MenuButton
      label={t("oversight.devices.bound.rebind.more", { name: text(request.official.name) })}
      renderTrigger={(open) => (
        <IconButton
          label={t("oversight.devices.bound.rebind.more", { name: text(request.official.name) })}
          onPress={open}
        >
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => {
        if (key === "approve" || key === "decline") onDecide({ request, decision: key });
      }}
    >
      <Dropdown.Item id="approve" textValue={t("oversight.devices.bound.rebind.approve")}>
        <Label>{t("oversight.devices.bound.rebind.approve")}</Label>
      </Dropdown.Item>
      <Dropdown.Item id="decline" textValue={t("oversight.devices.bound.rebind.decline")}>
        <Label>{t("oversight.devices.bound.rebind.decline")}</Label>
      </Dropdown.Item>
    </MenuButton>
  );
}

/** The rebinds waiting for this official: who asked and for which device, why, when, and the decision menu. */
function useWaitingColumns(onDecide: (ask: NonNullable<Decision>) => void) {
  const { t } = useI18n();
  const { date } = useFmt();
  const columns: SummaryColumn<RebindRequest>[] = [
    {
      id: "who",
      header: t("oversight.devices.bound.col.owner"),
      cell: rebindWhoOf,
    },
    {
      id: "reason",
      header: t("oversight.devices.bound.rebind.reason"),
      cell: (r) => t(`oversight.devices.bound.rebind.reason.${r.reason}`),
    },
    {
      id: "asked",
      header: t("oversight.devices.bound.col.asked"),
      cell: (r) => date(r.requestedAt),
    },
    {
      id: "actions",
      header: t("oversight.access.col.actions"),
      align: "end",
      cell: (r) => <RebindActions request={r} onDecide={onDecide} />,
    },
  ];
  return columns;
}

function Waiting({ list, session }: { list: BoundDevices; session: OversightSession }) {
  const { t, text } = useI18n();
  const approve = useApproveRebind();
  const intent = useIntentKey();
  const fail = useWriteFail("oversight.devices.refused.");
  const [ask, setAsk] = useState<Decision>(null);
  const columns = useWaitingColumns(setAsk);
  const mine = rebindsToDecide(list, session.official.id);
  if (mine.length === 0) return null;

  const confirm = () => {
    if (!ask) return;
    approve.mutate(
      { rebindId: ask.request.id, decision: ask.decision },
      {
        intentKey: intent,
        onSuccess: () => {
          intent.renew();
          notify.success(
            t(
              ask.decision === "approve"
                ? "oversight.devices.bound.rebind.approved"
                : "oversight.devices.bound.rebind.declined",
            ),
          );
          setAsk(null);
        },
        onError: (error) => {
          setAsk(null);
          void fail(error);
        },
      },
    );
  };

  return (
    <Block title={t("oversight.devices.bound.waiting")}>
      <SummaryTable
        caption={t("oversight.devices.bound.waiting")}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={620}
        rows={mine}
      />
      <OverlayConfirm
        body={
          ask
            ? t(
                ask.decision === "approve"
                  ? "oversight.devices.bound.rebind.approveWhy"
                  : "oversight.devices.bound.rebind.declineWhy",
                { name: text(ask.request.official.name) },
              )
            : undefined
        }
        confirmLabel={t(
          ask?.decision === "approve"
            ? "oversight.devices.bound.rebind.approve"
            : "oversight.devices.bound.rebind.decline",
        )}
        isOpen={ask !== null}
        isPending={approve.isPending}
        title={t(
          ask?.decision === "approve"
            ? "oversight.devices.bound.rebind.approveAsk"
            : "oversight.devices.bound.rebind.declineAsk",
        )}
        tone={ask?.decision === "approve" ? "danger" : "default"}
        onCancel={() => setAsk(null)}
        onConfirm={confirm}
      />
    </Block>
  );
}

/** The devices of the officials the caller's reach meets (an authority-wide read; nobody outside reach is listed). */
function Reach({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const reads = useBoundDevices({ scope: "authority" });
  return (
    <Block title={t("oversight.devices.bound.reach")}>
      <p className="text-sm text-muted">{t("oversight.devices.bound.reachWhy")}</p>
      <QueryState query={reads} rows={3}>
        {(list) => <ReachTable list={list} session={session} />}
      </QueryState>
    </Block>
  );
}

function ReachTable({ list, session }: { list: BoundDevices; session: OversightSession }) {
  const { t } = useI18n();
  const columns = useDeviceColumns(null, true, session.now);
  const others = list.devices.filter((d) => d.owner.id !== session.official.id);
  return (
    <>
      <Waiting list={list} session={session} />
      {others.length === 0 ? (
        <EmptyState
          title={t("oversight.devices.bound.reachEmpty.title")}
          why={t("oversight.devices.bound.reachEmpty.why")}
        />
      ) : (
        <SummaryTable
          caption={t("oversight.devices.bound.reach")}
          columns={columns}
          getRowId={(d) => d.id}
          minWidth={760}
          rows={others}
        />
      )}
    </>
  );
}

function OwnDeviceActions({
  device,
  onRebind,
}: {
  device: BoundDevice;
  onRebind: (device: BoundDevice) => void;
}) {
  const { t } = useI18n();
  return (
    <MenuButton
      label={t("oversight.devices.bound.more", { name: device.name })}
      renderTrigger={(open) => (
        <IconButton label={t("oversight.devices.bound.more", { name: device.name })} onPress={open}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => {
        if (key === "rebind") onRebind(device);
      }}
    >
      <Dropdown.Item id="rebind" textValue={t("oversight.devices.bound.rebind.action")}>
        <Label>{t("oversight.devices.bound.rebind.action")}</Label>
      </Dropdown.Item>
    </MenuButton>
  );
}

/** Your own devices: the shared columns and, where a rebind may be asked for, its menu. */
function useOwnColumns(
  base: SummaryColumn<BoundDevice>[],
  rebinds: BoundDevices["rebinds"] | undefined,
  onRebind: (device: BoundDevice) => void,
) {
  const { t } = useI18n();
  const columns: SummaryColumn<BoundDevice>[] = [
    ...base,
    {
      id: "actions",
      header: t("oversight.access.col.actions"),
      align: "end",
      cell: (d) =>
        rebinds && canRequestRebind(d, rebinds) ? (
          <OwnDeviceActions device={d} onRebind={onRebind} />
        ) : null,
    },
  ];
  return columns;
}

/** Bound devices on the Devices page: yours, binding this browser, and for a reviewer the waiting rebinds and the reach. */
export function BoundDevicesBlock({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const stack = useSettingsStack();
  const mine = useBoundDevices();
  const thisDevice = useThisDevice();
  const baseColumns = useDeviceColumns(thisDevice.device?.id ?? null, false, session.now);
  const showRebind = (device: BoundDevice) =>
    stack.show(<RebindSheet device={device} onClose={() => stack.hide()} />);
  const columns = useOwnColumns(baseColumns, mine.data?.rebinds, showRebind);
  // An official who neither makes visits nor reviews them has nothing to prove with a device.
  const relevant = session.can.conductInspections || session.can.reviewVisits;
  if (!relevant) return null;

  const showBind = () =>
    stack.show(
      <BindDeviceSheet stacked onBound={() => void mine.refetch()} onClose={() => stack.hide()} />,
    );

  return (
    <div className="space-y-4" data-testid="bound-devices">
      <Block
        aside={
          <Button
            size="sm"
            variant={thisDevice.deviceId ? "secondary" : "primary"}
            onPress={showBind}
          >
            <Plus aria-hidden className="size-4" />
            {t("oversight.devices.bound.bind")}
          </Button>
        }
        title={t("oversight.devices.bound.title")}
      >
        <p className="text-sm text-muted">{t("oversight.devices.bound.intro")}</p>
        <QueryState query={mine} rows={3}>
          {(list) => {
            const own = ownDevices(list, session.official.id);
            return own.length === 0 ? (
              <EmptyState
                title={t("oversight.devices.bound.empty.title")}
                why={t("oversight.devices.bound.empty.why")}
              />
            ) : (
              <SummaryTable
                caption={t("oversight.devices.bound.title")}
                columns={columns}
                getRowId={(d) => d.id}
                minWidth={760}
                rows={own}
              />
            );
          }}
        </QueryState>
      </Block>
      {session.can.reviewVisits ? <Reach session={session} /> : null}
    </div>
  );
}
