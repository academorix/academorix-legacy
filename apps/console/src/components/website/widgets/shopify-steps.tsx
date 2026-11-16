import { CircleInfo, Copy, CopyCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useWidgetT } from "./strings";

/*
 * The Code step's Shopify tab (board EmbedShopify, "An app block in the theme editor"): the Academorix
 * widgets app is a theme app extension (integrations/shopify/academorix-widgets), so a shop owner adds a
 * block in the theme editor and pastes the site address and the publishable key into its settings. The
 * key is shown above the tabs; this tab gives the five steps and the site address to copy. The shop's
 * address is then allowed on the key (the Allowed sites step): the extension asks for no access to the
 * shop, so nothing connects by itself.
 */

const STEPS = [1, 2, 3, 4, 5] as const;

export function ShopifySteps({ origin }: { origin: string | null }) {
  const w = useWidgetT();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <b className="type-small font-semibold!">
          {w("console.website.widgets.code.shopify.title")}
        </b>
        <p className="type-small text-muted">{w("console.website.widgets.code.shopify.lead")}</p>
      </div>

      <ol
        aria-label={w("console.website.widgets.code.shopify.steps")}
        className="m-0 flex list-none flex-col gap-3 p-0"
        role="list"
      >
        {STEPS.map((n) => (
          <li key={n} className="flex items-start gap-3">
            <span
              aria-hidden
              className="type-caption grid size-6 shrink-0 place-items-center rounded-full border border-separator font-semibold! tabular-nums"
            >
              {n}
            </span>
            <span className="type-small pt-0.5">
              {w(`console.website.widgets.code.shopify.step${n}`)}
            </span>
          </li>
        ))}
      </ol>

      <SiteAddress origin={origin} />

      <p className="type-small flex items-start gap-2 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{w("console.website.widgets.code.shopify.nothing")}</span>
      </p>
    </div>
  );
}

/**
 * The academy's site address with its Copy button (the board's Academy site address field): the one
 * thing a shop owner pastes into the block's settings. Also shown in the Install steps dialog.
 */
export function SiteAddress({ origin }: { origin: string | null }) {
  const w = useWidgetT();
  const t = useT();
  const [done, setDone] = useState(false);
  return origin ? (
    <div className="flex flex-col gap-1.5">
      <span className="type-small font-semibold!">
        {w("console.website.widgets.code.shopify.site")}
      </span>
      <div className="flex items-center gap-2">
        <div
          aria-label={w("console.website.widgets.code.shopify.site")}
          className="flex min-h-10 min-w-0 flex-1 items-center rounded-(--field-radius) border border-field-border bg-field-background px-3 py-1.5"
          role="group"
        >
          <bdi className="type-small font-mono! break-all" dir="ltr" translate="no">
            {origin}
          </bdi>
        </div>
        <Button
          size="sm"
          variant="outline"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(origin);
              setDone(true);
              notify.success(t("console.website.hubDomain.copied"));
            } catch {
              notify.danger(t("console.settings.copy.failed"));
            }
          }}
        >
          {done ? (
            <CopyCheck aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {w("console.website.widgets.code.shopify.copySite")}
        </Button>
      </div>
      <p className="type-caption text-muted">
        {w("console.website.widgets.code.shopify.siteHint")}
      </p>
    </div>
  ) : (
    <Notice kind="warning">{w("console.website.widgets.code.noOrigin")}</Notice>
  );
}
