import { useBoosts, useMetaAdsConnection } from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { PageTabs } from "../../layout/page-tabs";
import { PageHeader } from "../../ui";
import {
  META_RETURN_KIND,
  metaReturnWord,
  newBoostAction,
  type AdsTab,
  type NewBoostBlock,
} from "./ads-model";
import { BoostsTab } from "./boosts-tab";
import { ChannelsTab } from "./channels-tab";

/*
 * /marketing/ads (ACA-1521, boards BoostConnect, BoostFlowP1, BoostFlowP2): Boosts | Channels.
 * Boosts lists the academy's boosts with Meta's figures; Channels holds the Meta card (the
 * academy's own ad account), the rules fixed for every boost and the channels still Coming.
 * New boost opens the 760 px drawer (`/marketing/ads/new`, its own chunk); until Meta is connected
 * with an ad account chosen it stays on the page, disabled, with what to do first (round 2, D4).
 * Everything the page offers follows the server's answers; the server refuses everything while Boost
 * is off.
 */
export function AdsView() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [waiting, setWaiting] = useState(false);
  const meta = useMetaAdsConnection({ waiting });
  const boosts = useBoosts();
  const returned = metaReturnWord(location.search);
  const newBoost = newBoostAction(meta.data, boosts.data?.canManage ?? false);

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          newBoost.kind === "ready" ? (
            <Button onPress={() => void navigate("/marketing/ads/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.ads.new")}
            </Button>
          ) : newBoost.kind === "blocked" ? (
            <NewBoostNotNow reason={newBoost.reason} />
          ) : null
        }
        description={t("marketing.ads.pageDescription")}
        title={t("marketing.ads.pageTitle")}
      />
      {returned ? (
        <Notice
          dismissLabel={t("marketing.ads.meta.returnDismiss")}
          kind={META_RETURN_KIND[returned]}
          onDismiss={() => void navigate("/marketing/ads?tab=channels", { replace: true })}
        >
          {t(`marketing.ads.meta.return.${returned}`)}
        </Notice>
      ) : null}
      <PageTabs<AdsTab>
        ariaLabel={t("marketing.ads.tabs.label")}
        defaultValue={returned ? "channels" : "boosts"}
        tabs={[
          {
            id: "boosts",
            label: t("marketing.ads.tabs.boosts"),
            count: boosts.data?.items.length ?? null,
            content: <BoostsTab query={boosts} />,
          },
          {
            id: "channels",
            label: t("marketing.ads.tabs.channels"),
            content: <ChannelsTab query={meta} waiting={waiting} onWaiting={setWaiting} />,
          },
        ]}
      />
    </div>
  );
}

/**
 * New boost, not now (ui.md "not now"; round 2, D4): disabled, the reason in its tooltip and as the
 * line under it. A disabled button can't take focus, so the wrapper does and the reason is its name.
 */
function NewBoostNotNow({ reason }: { reason: NewBoostBlock }) {
  const t = useT();
  const label = t("marketing.ads.new");
  const why = t(`marketing.ads.newBlocked.${reason}`);
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end sm:text-end">
      <Tooltip delay={200}>
        <Tooltip.Trigger
          aria-label={t("marketing.ads.newBlockedLabel", { action: label, reason: why })}
          className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Button isDisabled aria-hidden excludeFromTabOrder>
            <Plus aria-hidden className="size-4" />
            {label}
          </Button>
        </Tooltip.Trigger>
        <Tooltip.Content placement="bottom">{why}</Tooltip.Content>
      </Tooltip>
      {/* Read by eye; the wrapper above already names the reason for a screen reader. */}
      <p aria-hidden="true" className="type-caption max-w-xs text-muted">
        {why}
      </p>
    </div>
  );
}
