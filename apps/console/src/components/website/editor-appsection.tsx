import {
  ACADEMORIX_APP,
  SITE_LIMITS,
  type SiteAppSection,
  type SiteLocale,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowRight, CircleCheck, Clock } from "@gravity-ui/icons";
import { Link } from "react-router";

import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { EditorCrest } from "./editor-crest";
import { LangText, type LangProps } from "./fields";
import { FieldProblem, SavedLine, StatusRow, useDraft } from "./panel-bits";

/*
 * The App download section's panel (board EditorSectionAppDownload): which app the section shows
 * (the academy's own store app once Apple and Google both approve it, the shared Academorix app
 * with the academy chosen until then; it switches by itself, nothing to pick here), the heading,
 * the short line, and the badges and QR code the section draws from that app. The add-on's state
 * comes from the server; the store ids are read-only here (they belong to the add-on in Apps).
 * The website's own limits are used: heading 120, short line 240.
 */

type Props = LangProps & {
  section: SiteAppSection;
  onChange: (next: SiteAppSection) => void;
  locales: readonly SiteLocale[];
};

const actionLink =
  "type-caption inline-flex min-h-8 items-center gap-1 justify-self-start font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function AppFields({ section: s, onChange, locales: _l, ...lp }: Props) {
  const t = useT();
  const { tenant } = useTenant();
  const app = useDraft()?.brandedApp ?? null;
  const academy = tenant?.name ?? "";
  const own = app?.status === "live" && !!app.name;
  const review = app?.status === "in_review";
  const name = own ? app!.name! : ACADEMORIX_APP.name;
  const empty = !Object.values(s.title ?? {}).some((v) => v?.trim());
  const set = (patch: Partial<SiteAppSection>) => onChange({ ...s, ...patch });

  return (
    <div className="grid gap-5">
      <StatusRow
        chip={
          review ? (
            <StatusChip icon={Clock} label={t("console.website.app.inReview")} tone="warning" />
          ) : (
            <StatusChip icon={CircleCheck} label={t("console.website.app.live")} tone="success" />
          )
        }
        detail={own ? t("console.website.appSection.own") : t("console.website.appSection.shared")}
        title={name}
      />
      {own ? null : (
        <Notice
          actions={
            <Link className={actionLink} to="/apps">
              {t("console.website.appSection.seeOwn")}
              <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
            </Link>
          }
          kind="info"
        >
          {review
            ? t("console.website.appSection.reviewing", { academy })
            : t("console.website.appSection.sharedHelp", { academy })}
        </Notice>
      )}

      <LangText
        {...lp}
        isRequired
        isInvalid={empty && !!s.intro}
        label={t("console.settings.website.title")}
        maxLength={SITE_LIMITS.title}
        placeholder={t("console.website.appSection.titleExample", { name })}
        value={s.title}
        onChange={(title) => set({ title })}
      />
      {empty && lp.lang === lp.defaultLocale ? (
        <FieldProblem>{t("console.website.appSection.addTitle")}</FieldProblem>
      ) : null}
      <LangText
        {...lp}
        multiline
        label={t("console.website.appSection.line")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.intro}
        onChange={(intro) => set({ intro })}
      />

      <ul className="grid divide-y divide-separator rounded-lg border border-separator bg-surface">
        <li className="flex items-start gap-3 p-3">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <b className="type-small">{t("console.website.appSection.appStoreBadge")}</b>
            <span className="type-caption text-muted" dir="auto">
              {own && app?.appStoreId
                ? t("console.website.app.appStoreId", { name, id: app.appStoreId })
                : t("console.website.appSection.storeShared", { name })}
            </span>
          </span>
        </li>
        <li className="flex items-start gap-3 p-3">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <b className="type-small">{t("console.website.appSection.playBadge")}</b>
            <span className="type-caption text-muted" dir="auto">
              {own && app?.playPackage
                ? app.playPackage
                : t("console.website.appSection.storeShared", { name })}
            </span>
          </span>
        </li>
        <li className="flex items-start gap-3 p-3">
          <EditorCrest size={20} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <b className="type-small">{t("console.website.appSection.qr")}</b>
            <span className="type-caption text-muted">
              {t("console.website.appSection.qrHelp")}
            </span>
          </span>
        </li>
      </ul>
      <p className="type-caption text-muted">{t("console.website.appSection.switches")}</p>
      <p className="type-caption text-muted">{t("console.website.blocks.app.where")}</p>

      <SavedLine state={empty ? "notSaved" : "saved"} />
    </div>
  );
}
