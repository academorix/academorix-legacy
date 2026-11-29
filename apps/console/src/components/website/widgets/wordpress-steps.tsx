import { CircleInfo, Copy, CopyCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { useWidgetT, type WidgetKey } from "./strings";
import { WORDPRESS_STEPS, wordpressShortcode } from "./wordpress-model";
import type { WidgetDraft } from "./widgets-model";

/*
 * The Code step's WordPress tab (board EmbedWordPress): the plugin, its steps and the two things to
 * copy, the site address and the shortcode. Connecting is the plugin's own button (an admin says yes in
 * this console, `connect-page.tsx`); the key is shown above the tabs and can be pasted by hand. The
 * plugin is Beta and holds only the publishable key.
 */

export function WordPressSteps({
  origin,
  draft,
  branchKey,
}: {
  origin: string | null;
  draft: WidgetDraft;
  branchKey: string | null;
}) {
  const w = useWidgetT();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <b className="type-small font-semibold!">
            {w("console.website.widgets.code.wordpress.title")}
          </b>
          <StatusChip
            icon={CircleInfo}
            label={w("console.website.widgets.code.wordpress.beta")}
            tone="default"
          />
        </div>
        <p className="type-small text-muted">{w("console.website.widgets.code.wordpress.lead")}</p>
      </div>

      <ol
        aria-label={w("console.website.widgets.code.wordpress.steps")}
        className="m-0 flex list-none flex-col gap-3 p-0"
        role="list"
      >
        {WORDPRESS_STEPS.map((n) => (
          <li key={n} className="flex items-start gap-3">
            <span
              aria-hidden
              className="type-caption grid size-6 shrink-0 place-items-center rounded-control border border-separator font-semibold! tabular-nums"
            >
              {n}
            </span>
            <span className="type-small pt-0.5">
              {w(`console.website.widgets.code.wordpress.step${n}` as WidgetKey)}
            </span>
          </li>
        ))}
      </ol>

      {origin ? (
        <CopyField
          copyLabel={w("console.website.widgets.code.wordpress.copySite")}
          hint={w("console.website.widgets.code.wordpress.siteHint")}
          label={w("console.website.widgets.code.wordpress.site")}
          value={origin}
        />
      ) : (
        <Notice kind="warning">{w("console.website.widgets.code.noOrigin")}</Notice>
      )}

      <CopyField
        copyLabel={w("console.website.widgets.code.wordpress.copyShortcode")}
        hint={w("console.website.widgets.code.wordpress.shortcodeHint")}
        label={w("console.website.widgets.code.wordpress.shortcode")}
        value={wordpressShortcode(draft, branchKey)}
      />

      <p className="type-small flex items-start gap-2 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{w("console.website.widgets.code.wordpress.nothing")}</span>
      </p>
    </div>
  );
}

/** A read-only value with its label, a Copy button and a hint (the same look as the Shopify tab). */
function CopyField({
  label,
  value,
  copyLabel,
  hint,
}: {
  label: string;
  value: string;
  copyLabel: string;
  hint: string;
}) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="type-small font-semibold!">{label}</span>
      <div className="flex items-center gap-2">
        <div
          aria-label={label}
          className="flex min-h-10 min-w-0 flex-1 items-center rounded-(--field-radius) border border-field-border bg-field-background px-3"
          role="group"
        >
          <bdi className="type-small truncate font-mono!" dir="ltr" translate="no">
            {value}
          </bdi>
        </div>
        <Button
          size="sm"
          variant="outline"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(value);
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
          {copyLabel}
        </Button>
      </div>
      <p className="type-caption text-muted">{hint}</p>
    </div>
  );
}
