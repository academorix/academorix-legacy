import {
  ACADEMORIX_APP,
  SITE_APP_SECTION_SWITCHES,
  SITE_BLOCK_LIMITS,
  SITE_LIMITS,
  siteAppSectionOn,
  type SiteAppSection,
  type SiteAppSectionSwitch,
  type SiteLocale,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowRight, CircleCheck, CircleXmark, Clock } from "@gravity-ui/icons";
import { Link } from "react-router";

import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { LangText, Toggle, type LangProps } from "./fields";
import { FieldProblem, SavedLine, StatusRow, useDraft } from "./panel-bits";

/*
 * The App download section's panel (board EditorSectionAppDownload): which app the section shows
 * (the academy's own store app once Apple and Google both approve it, the shared Academorix app
 * with the academy chosen until then; it switches by itself, nothing to pick here), the heading,
 * the short line, and the badges and QR code the section draws from that app. The add-on's state
 * comes from the server; the store ids are read-only here (they belong to the add-on in Apps).
 * The website's own limits are used: heading 120, short line 240 (the board's 80 and 160 are
 * samples). Each badge and the QR code is a switch, on unless switched off; with all three off
 * the section has no way to get the app, which the editor says and the publish refuses.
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
  // It was live and the add-on stopped: the section shows the Academorix app by itself.
  const ended = app?.status === "ended";
  const name = own ? app!.name! : ACADEMORIX_APP.name;
  const empty = !Object.values(s.title ?? {}).some((v) => v?.trim());
  const set = (patch: Partial<SiteAppSection>) => onChange({ ...s, ...patch });
  const noWay = SITE_APP_SECTION_SWITCHES.every((k) => !siteAppSectionOn(s, k));
  const flip = (k: SiteAppSectionSwitch, on: boolean) => set({ [k]: on });

  return (
    <div className="grid gap-5">
      <StatusRow
        chip={
          ended ? (
            <StatusChip
              icon={CircleXmark}
              label={t("console.website.app.addOnEnded")}
              tone="default"
            />
          ) : review ? (
            <StatusChip icon={Clock} label={t("console.website.app.inReview")} tone="warning" />
          ) : (
            <StatusChip icon={CircleCheck} label={t("console.website.app.live")} tone="success" />
          )
        }
        detail={
          own
            ? t("console.website.appSection.own")
            : ended
              ? t("console.website.appSection.sharedAfterEnd")
              : t("console.website.appSection.shared")
        }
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
            : ended
              ? t("console.website.appSection.afterEnd")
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
        maxLength={SITE_BLOCK_LIMITS.appIntro}
        value={s.intro}
        onChange={(intro) => set({ intro })}
      />

      <div className="grid gap-3">
        <Toggle
          help={
            own && app?.appStoreId
              ? t("console.website.app.appStoreId", { name, id: app.appStoreId })
              : t("console.website.appSection.storeShared", { name })
          }
          isSelected={siteAppSectionOn(s, "appStore")}
          label={t("console.website.appSection.appStoreBadge")}
          onChange={(on) => flip("appStore", on)}
        />
        <Toggle
          help={
            own && app?.playPackage
              ? app.playPackage
              : t("console.website.appSection.storeShared", { name })
          }
          isSelected={siteAppSectionOn(s, "googlePlay")}
          label={t("console.website.appSection.playBadge")}
          onChange={(on) => flip("googlePlay", on)}
        />
        <Toggle
          help={t("console.website.appSection.qrHelp")}
          isSelected={siteAppSectionOn(s, "qr")}
          label={t("console.website.appSection.qr")}
          onChange={(on) => flip("qr", on)}
        />
        {noWay ? <FieldProblem>{t("console.website.appSection.noWay")}</FieldProblem> : null}
      </div>
      <p className="type-caption text-muted">{t("console.website.blocks.app.where")}</p>

      <SavedLine state={empty || noWay ? "notSaved" : "saved"} />
    </div>
  );
}
