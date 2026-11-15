import { useMe } from "@academorix/api/react";
import {
  SITE_V2_LIMITS,
  type SiteQuoteItem,
  type SiteQuotePermission,
  type SiteQuotesSection,
} from "@academorix/domain";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Checkbox, Label } from "@heroui/react";

import { formatDate } from "@/components/dashboard/format";
import { StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { ItemList, LangText, type LangProps } from "./fields";

/*
 * Reviews (new kind `quotes`, content contract §3; canvas QuotePermission "Choosing quotes in
 * the editor"): a guardian's words with a role, never a name ("Parent of a U10 swimmer"). A review
 * is shown only with the guardian's permission, which the editor records here (who and when, kept
 * in the draft and never public); the publish check refuses a review without it. A name cannot be
 * checked by code, so the form tells the editor never to write a child's name.
 */

export function QuotesFields({
  section: s,
  onChange,
  ...lp
}: LangProps & { section: SiteQuotesSection; onChange: (next: SiteQuotesSection) => void }) {
  const t = useT();
  return (
    <div className="grid gap-4">
      <p className="type-small text-muted">{t("console.website.quotes.explain")}</p>
      <ItemList<SiteQuoteItem>
        addLabel={t("console.website.quotes.add")}
        items={s.items}
        max={SITE_V2_LIMITS.quoteItems}
        name={(q, i) => q.role[lp.lang] || t("console.website.quotes.numbered", { n: i + 1 })}
        newItem={() => ({ quote: {}, role: {}, permission: null })}
        onChange={(items) => onChange({ ...s, items })}
      >
        {(q, set) => (
          <>
            <LangText
              {...lp}
              isRequired
              multiline
              help={t("console.website.quotes.quoteHelp", { count: SITE_V2_LIMITS.quote })}
              label={t("console.website.quotes.quote")}
              maxLength={SITE_V2_LIMITS.quote}
              value={q.quote}
              onChange={(quote) => set({ ...q, quote })}
            />
            <LangText
              {...lp}
              isRequired
              help={t("console.website.quotes.roleHelp")}
              label={t("console.website.quotes.role")}
              maxLength={SITE_V2_LIMITS.quoteRole}
              value={q.role}
              onChange={(role) => set({ ...q, role })}
            />
            <Permission
              value={q.permission ?? null}
              onChange={(permission) => set({ ...q, permission })}
            />
          </>
        )}
      </ItemList>
    </div>
  );
}

/** The guardian's permission: confirmed by the editor, recorded with who and when. */
function Permission({
  value,
  onChange,
}: {
  value: SiteQuotePermission | null;
  onChange: (p: SiteQuotePermission | null) => void;
}) {
  const t = useT();
  const me = useMe().data;
  const mine = !!value && value.recordedBy === me?.user.id;
  return (
    <div className="grid gap-2">
      <Checkbox
        isDisabled={!me && !value}
        isSelected={!!value}
        onChange={(on) =>
          onChange(
            on && me ? { recordedBy: me.user.id, recordedAt: new Date().toISOString() } : null,
          )
        }
      >
        <Checkbox.Content className="flex items-start gap-2">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Label className="type-small">{t("console.website.quotes.permission")}</Label>
        </Checkbox.Content>
      </Checkbox>
      <div className="flex flex-wrap items-center gap-2">
        {value ? (
          <>
            <StatusChip
              icon={CircleCheck}
              label={t("console.website.quotes.recorded")}
              tone="success"
            />
            <span className="type-caption text-muted">
              {mine
                ? t("console.website.quotes.recordedByYou", { date: formatDate(value.recordedAt) })
                : t("console.website.quotes.recordedOn", { date: formatDate(value.recordedAt) })}
            </span>
          </>
        ) : (
          <>
            <StatusChip
              icon={TriangleExclamation}
              label={t("console.website.quotes.needed")}
              tone="warning"
            />
            <span className="type-caption text-muted">
              {t("console.website.quotes.neededHelp")}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
