import { useBoosts, useMetaAdsConnection } from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { PageTabs } from "../../layout/page-tabs";
import { PageHeader } from "../../ui";
import { META_RETURN_KIND, mayStartBoost, metaReturnWord, type AdsTab } from "./ads-model";
import { BoostsTab } from "./boosts-tab";
import { ChannelsTab } from "./channels-tab";

/*
 * /marketing/ads (ACA-1521, boards BoostConnect, BoostFlowP1, BoostFlowP2): Boosts | Channels.
 * Boosts lists the academy's boosts with Meta's figures; Channels holds the Meta card (the
 * academy's own ad account), the rules fixed for every boost and the channels still Coming.
 * New boost opens the 760 px drawer (`/marketing/ads/new`, its own chunk). Everything the page
 * offers follows the server's answers; the server refuses everything while Boost is off.
 */
export function AdsView() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [waiting, setWaiting] = useState(false);
  const meta = useMetaAdsConnection({ waiting });
  const boosts = useBoosts();
  const returned = metaReturnWord(location.search);
  const canStart =
    !!meta.data && mayStartBoost(meta.data) && meta.data.canManage && !!boosts.data?.canManage;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          canStart ? (
            <Button onPress={() => void navigate("/marketing/ads/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.ads.new")}
            </Button>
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
