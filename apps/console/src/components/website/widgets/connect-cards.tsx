import { useDisconnectWidgetConnection } from "@academorix/api/react";
import type { WidgetConnectionWire, WidgetConnectPlatform } from "@academorix/domain";
import { CircleCheck, CircleXmark, PlugConnection, TriangleExclamation } from "@gravity-ui/icons";
import { AlertDialog, Button, Modal } from "@heroui/react";
import { useState } from "react";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { formatDateTime } from "@/components/dashboard/format";
import { Notice, StatusChip, notify } from "@/components/platform";
import { ArrowLink } from "@/components/platform/arrow-link";

import { BY_HAND_STEPS, connectCards, INSTALL_STEPS, isolated, shopHost } from "./connect-model";
import { SiteAddress } from "./shopify-steps";
import { useWidgetT } from "./strings";
import { useWidgetsSite } from "./use-widgets-site";

/*
 * The plugin and app cards (canvas EmbedUsage "WordPress plugin" and "Shopify app", then the
 * connected state of EmbedWordPress / EmbedShopify seen from the console):
 *
 *   Ready to install   the board's card: a plug and the name, the chip, one sentence, Install
 *   Connected          the same card with the shop's address, the key, who said yes and when,
 *                      "Install steps" for the next shop, and Disconnect (with its confirm)
 *
 * Usage shows both platforms; Keys shows only what is connected. What is connected, who may
 * disconnect (`canManage`) and every refusal are the server's answer (`GET /marketing/site/widget-keys`).
 * Install opens the steps in a dialog; the plugin or app starts the connection and an admin says
 * yes on the console's approval page (`connect-page.tsx`), so nothing here connects a shop. Both
 * platforms work this way: the Shopify app is opened in Shopify admin and its Connect button asks
 * for the same approval. Shopify also keeps its by-hand steps in the dialog as the fallback.
 */

export function ConnectCards({
  connections,
  canManage,
  screen,
}: {
  connections: readonly WidgetConnectionWire[];
  canManage: boolean;
  screen: "usage" | "keys";
}) {
  const [steps, setSteps] = useState<WidgetConnectPlatform | null>(null);
  const site = useWidgetsSite();
  const [leaving, setLeaving] = useState<WidgetConnectionWire | null>(null);
  const cards = connectCards(connections, screen);
  if (!cards.length) return null;
  return (
    <>
      <div className={screen === "usage" ? "grid gap-4 md:grid-cols-2" : "flex flex-col gap-4"}>
        {cards.map((c) => (
          <PlatformCard
            key={c.platform}
            canManage={canManage}
            connected={c.connected}
            platform={c.platform}
            screen={screen}
            onDisconnect={setLeaving}
            onInstall={setSteps}
          />
        ))}
      </div>
      <InstallSteps
        origin={site.state === "ready" ? site.origin : null}
        platform={steps}
        onClose={() => setSteps(null)}
      />
      <DisconnectDialog connection={leaving} onClose={() => setLeaving(null)} />
    </>
  );
}

function PlatformCard({
  platform,
  connected,
  canManage,
  screen,
  onInstall,
  onDisconnect,
}: {
  platform: WidgetConnectPlatform;
  connected: readonly WidgetConnectionWire[];
  canManage: boolean;
  screen: "usage" | "keys";
  onInstall: (p: WidgetConnectPlatform) => void;
  onDisconnect: (c: WidgetConnectionWire) => void;
}) {
  const w = useWidgetT();
  const title = w(`console.website.widgets.${platform}.title`);
  const ready = connected.length === 0;
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-surface border border-separator bg-surface p-4"
      data-connect-card={platform}
      data-state={ready ? "ready" : "connected"}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-h3 flex items-center gap-2">
          <PlugConnection aria-hidden className="size-4 shrink-0" />
          {title}
        </h2>
        <StatusChip
          icon={CircleCheck}
          label={w(
            ready
              ? "console.website.widgets.connect.ready"
              : "console.website.widgets.connect.connected",
          )}
          tone="success"
        />
      </div>
      {ready ? (
        <>
          <p className="type-small text-muted">{w(`console.website.widgets.${platform}.body`)}</p>
          <Button
            aria-label={w("console.website.widgets.connect.installA11y", { name: title })}
            className="self-start"
            size="sm"
            variant="outline"
            onPress={() => onInstall(platform)}
          >
            <PlugConnection aria-hidden className="size-4" />
            {w("console.website.widgets.connect.install")}
          </Button>
        </>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {connected.map((c) => (
              <li key={c.keyId}>
                <Connection canManage={canManage} connection={c} onDisconnect={onDisconnect} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              aria-label={w("console.website.widgets.connect.stepsLinkA11y", { name: title })}
              size="sm"
              variant="outline"
              onPress={() => onInstall(platform)}
            >
              {w("console.website.widgets.connect.stepsLink")}
            </Button>
            {screen === "usage" ? (
              <ArrowLink to="/website/widgets?tab=keys">
                {w("console.website.widgets.connect.manage")}
              </ArrowLink>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** One connected shop: its address, the key, who said yes and when, and Disconnect. */
function Connection({
  connection: c,
  canManage,
  onDisconnect,
}: {
  connection: WidgetConnectionWire;
  canManage: boolean;
  onDisconnect: (c: WidgetConnectionWire) => void;
}) {
  const w = useWidgetT();
  const host = shopHost(c.shop);
  return (
    <div
      className="flex flex-col gap-3 rounded-surface bg-surface-secondary p-3"
      data-connection={c.keyId}
    >
      <div className="flex flex-col gap-1">
        <bdi className="type-small font-mono! font-semibold!" dir="ltr">
          {host}
        </bdi>
        <span className="type-caption text-muted">
          {w("console.website.widgets.connect.onKey")}
        </span>
      </div>
      <dl className="type-small grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
        <dt className="text-muted">{w("console.website.widgets.connect.k.key")}</dt>
        <dd className="min-w-0">
          <span className="font-medium">{c.keyName}</span>{" "}
          <bdi className="type-caption font-mono! text-muted" dir="ltr">
            {c.keyPrefix}…
          </bdi>
        </dd>
        <dt className="text-muted">{w("console.website.widgets.connect.k.by")}</dt>
        <dd className="flex min-w-0 items-center gap-2">
          <StaffAvatar
            decorative
            className="size-6"
            name={c.approvedByName}
            role="admin"
            userId={c.approvedById}
          />
          <span>
            {c.approvedByName} · {formatDateTime(c.approvedAt)}
          </span>
        </dd>
      </dl>
      {c.shopLeftAt ? (
        <Notice icon={TriangleExclamation} kind="warning">
          {w("console.website.widgets.connect.left", {
            shop: isolated(host),
            date: formatDateTime(c.shopLeftAt),
          })}
        </Notice>
      ) : null}
      {c.ending ? (
        <Notice kind="info">
          {w(
            c.platform === "shopify"
              ? "console.website.widgets.connect.endingShopify"
              : "console.website.widgets.connect.ending",
          )}
        </Notice>
      ) : null}
      {canManage ? (
        <Button
          aria-label={w("console.website.widgets.connect.disconnectA11y", { shop: isolated(host) })}
          className="self-start border-danger text-danger"
          size="sm"
          variant="outline"
          onPress={() => onDisconnect(c)}
        >
          {w("console.website.widgets.connect.disconnect")}
        </Button>
      ) : null}
    </div>
  );
}

/** "Disconnect" asks first: the address leaves the key; a key with no other site stops. */
function DisconnectDialog({
  connection,
  onClose,
}: {
  connection: WidgetConnectionWire | null;
  onClose: () => void;
}) {
  const w = useWidgetT();
  const disconnect = useDisconnectWidgetConnection();
  const host = connection ? isolated(shopHost(connection.shop)) : "";
  return (
    <AlertDialog.Backdrop isOpen={!!connection} onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[460px]" data-editor-modal="">
          <AlertDialog.Header>
            <AlertDialog.Icon status="danger" />
            <span className="flex min-w-0 flex-col gap-1">
              <AlertDialog.Heading>
                {w("console.website.widgets.connect.disconnectTitle", { shop: host })}
              </AlertDialog.Heading>
              <span className="type-small text-muted">
                {connection?.keyName}{" "}
                <bdi className="font-mono" dir="ltr">
                  {connection?.keyPrefix}…
                </bdi>
              </span>
            </span>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <ul className="type-small flex flex-col gap-2">
              <li className="flex items-start gap-2">
                <CircleXmark aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                <span>
                  {w("console.website.widgets.connect.disconnectRemoves", { shop: host })}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>{w("console.website.widgets.connect.disconnectStops")}</span>
              </li>
              <li className="flex items-start gap-2">
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{w("console.website.widgets.connect.disconnectKept")}</span>
              </li>
            </ul>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="tertiary" onPress={onClose}>
              {w("console.website.widgets.connect.keep")}
            </Button>
            <Button
              isPending={disconnect.isPending}
              variant="danger"
              onPress={() =>
                connection &&
                disconnect.mutate(
                  { id: connection.keyId },
                  {
                    onSuccess: () => {
                      notify.success(
                        w("console.website.widgets.connect.disconnected", { shop: host }),
                      );
                      onClose();
                    },
                    onError: (e) => notify.apiError(e),
                  },
                )
              }
            >
              {w("console.website.widgets.connect.disconnect")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/**
 * The Install steps for a platform. WordPress: the plugin starts the connection, an admin says yes.
 * Shopify: the same, from the Academorix app in Shopify admin (press Connect, an admin says yes
 * here); under it, "by hand" in the theme editor with the site address to copy, as the fallback.
 */
function InstallSteps({
  platform,
  origin,
  onClose,
}: {
  platform: WidgetConnectPlatform | null;
  origin: string | null;
  onClose: () => void;
}) {
  const w = useWidgetT();
  // Keep the last platform while the dialog closes, so its words do not change under the fade.
  const [last, setLast] = useState<WidgetConnectPlatform>("wordpress");
  if (platform && platform !== last) setLast(platform);
  const p = platform ?? last;
  const byHand = BY_HAND_STEPS[p];
  return (
    <Modal.Backdrop isOpen={!!platform} onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="sm">
        <Modal.Dialog data-editor-modal="">
          <Modal.CloseTrigger aria-label={w("console.website.widgets.dialog.close")} />
          <Modal.Header className="flex flex-col items-start gap-1">
            <Modal.Heading className="type-h3">
              {w(`console.website.widgets.connect.installTitle.${p}`)}
            </Modal.Heading>
            <span className="type-small text-muted">
              {w(
                p === "shopify"
                  ? "console.website.widgets.connect.installLeadShopify"
                  : "console.website.widgets.connect.installLead",
              )}
            </span>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <StepList platform={p} steps={INSTALL_STEPS[p]} words="steps" />
            {byHand.length ? (
              <section
                aria-label={w("console.website.widgets.connect.byHand.title")}
                className="flex flex-col gap-3 border-t border-separator pt-4"
                data-install-by-hand={p}
              >
                <b className="type-small font-semibold!">
                  {w("console.website.widgets.connect.byHand.title")}
                </b>
                <StepList platform={p} steps={byHand} words="byHand" />
                <SiteAddress origin={origin} />
              </section>
            ) : null}
            <Notice kind="info">{w("console.website.widgets.connect.installNote")}</Notice>
          </Modal.Body>
          <Modal.Footer className="flex justify-end gap-2">
            <Button onPress={onClose}>{w("console.website.widgets.connect.installDone")}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** A numbered list of steps; `words` picks `connect.steps.<platform>.*` or `connect.byHand.*`. */
function StepList({
  platform,
  steps,
  words,
}: {
  platform: WidgetConnectPlatform;
  steps: readonly string[];
  words: "steps" | "byHand";
}) {
  const w = useWidgetT();
  return (
    <ol className="type-small flex flex-col gap-3">
      {steps.map((step, i) => (
        <li key={step} className="flex items-start gap-3">
          <span
            aria-hidden
            className="type-caption grid size-6 shrink-0 place-items-center rounded-control bg-surface-secondary font-semibold! tabular-nums"
          >
            {i + 1}
          </span>
          <span className="pt-0.5">
            {w(
              words === "steps"
                ? `console.website.widgets.connect.steps.${platform}.${step}`
                : `console.website.widgets.connect.byHand.${step}`,
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
