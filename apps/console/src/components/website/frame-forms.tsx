import {
  SITE_LIMITS,
  SITE_V2_LIMITS,
  type SiteAnnouncement,
  type SiteDocumentV2,
  type SiteLink,
  type SitePageV2,
} from "@academorix/domain";

import { useT } from "@/lib/i18n";

import {
  ItemList,
  LangText,
  LinkFields,
  OptionalLink,
  PlainText,
  Toggle,
  type LangProps,
} from "./fields";
import { cleanPath, isHome, newLink } from "./website-model";

/*
 * The settings of the parts around the pages (the end panel): the announcement bar, the header
 * and the footer (every page shows them), and a page itself (its name, address, hidden).
 * The academy's name and logo in the header are the brand's, never typed here.
 */

export function AnnouncementForm({
  value,
  onChange,
  ...lp
}: LangProps & {
  value: SiteAnnouncement | null;
  onChange: (a: SiteAnnouncement | null) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <Toggle
        isSelected={!!value}
        label={t("console.website.frame.announcementOn")}
        onChange={(on) => onChange(on ? { text: {}, link: null } : null)}
      />
      {value ? (
        <>
          <LangText
            {...lp}
            isRequired
            label={t("console.website.frame.announcementText")}
            maxLength={SITE_V2_LIMITS.announcement}
            value={value.text}
            onChange={(text) => onChange({ ...value, text })}
          />
          <OptionalLink
            {...lp}
            link={value.link}
            title={t("console.website.frame.announcementLink")}
            onChange={(link) => onChange({ ...value, link })}
          />
          <Toggle
            isSelected={!!value.hidden}
            label={t("console.website.frame.hideForNow")}
            onChange={(hidden) => onChange({ ...value, hidden })}
          />
        </>
      ) : null}
    </div>
  );
}

function LinkList({
  links,
  onChange,
  ...lp
}: LangProps & { links: SiteLink[]; onChange: (l: SiteLink[]) => void }) {
  const t = useT();
  return (
    <ItemList<SiteLink>
      addLabel={t("console.settings.website.addLink")}
      items={links}
      max={SITE_LIMITS.menuLinks}
      name={(l, i) => l.label[lp.lang] || t("console.website.frame.linkN", { n: i + 1 })}
      newItem={newLink}
      onChange={onChange}
    >
      {(l, set) => <LinkFields {...lp} link={l} onChange={set} />}
    </ItemList>
  );
}

export function HeaderForm({
  value,
  onChange,
  ...lp
}: LangProps & {
  value: SiteDocumentV2["header"];
  onChange: (h: SiteDocumentV2["header"]) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <p className="type-small text-muted">{t("console.website.frame.headerBrand")}</p>
      <h4 className="type-small font-semibold">{t("console.settings.website.menu.header")}</h4>
      <LinkList {...lp} links={value.links} onChange={(links) => onChange({ ...value, links })} />
      <OptionalLink
        {...lp}
        link={value.button}
        title={t("console.website.frame.headerButton")}
        onChange={(button) => onChange({ ...value, button })}
      />
    </div>
  );
}

export function FooterForm({
  value,
  onChange,
  ...lp
}: LangProps & {
  value: SiteDocumentV2["footer"];
  onChange: (f: SiteDocumentV2["footer"]) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <LangText
        {...lp}
        label={t("console.website.frame.tagline")}
        maxLength={SITE_LIMITS.title}
        value={value.tagline}
        onChange={(tagline) => onChange({ ...value, tagline })}
      />
      <h4 className="type-small font-semibold">{t("console.settings.website.menu.footer")}</h4>
      <LinkList {...lp} links={value.links} onChange={(links) => onChange({ ...value, links })} />
      <p className="type-small text-muted">{t("console.website.frame.footerFixed")}</p>
    </div>
  );
}

/** A page's own settings: its name in the menu, its address, hidden. SEO is in Settings. */
export function PageForm({
  page,
  onChange,
  ...lp
}: LangProps & {
  page: SitePageV2;
  onChange: (patch: Partial<Omit<SitePageV2, "id" | "sections">>) => void;
}) {
  const t = useT();
  const home = isHome(page);
  return (
    <div className="grid gap-3">
      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.pageTitle")}
        maxLength={SITE_LIMITS.title}
        value={page.title}
        onChange={(title) => onChange({ title })}
      />
      {home ? (
        <p className="type-small text-muted">{t("console.website.page.homeFixed")}</p>
      ) : (
        <>
          <PlainText
            help={t("console.settings.website.pathHelp")}
            label={t("console.settings.website.path")}
            maxLength={80}
            value={page.path}
            onChange={(v) => {
              // "/" is the home page's: another page keeps a path of its own.
              const path = cleanPath(v);
              if (path !== "/") onChange({ path });
            }}
          />
          <Toggle
            isSelected={!!page.hidden}
            label={t("console.website.page.hidden")}
            onChange={(hidden) => onChange({ hidden })}
          />
        </>
      )}
    </div>
  );
}
