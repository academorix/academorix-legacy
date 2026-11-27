import type { SiteEditorView } from "@academorix/api";
import { usePublishSite, useSaveSite, useSiteEditor } from "@academorix/api/react";
import {
  addPolicyPage,
  searchConsoleToken,
  SITE_EVENT_KINDS,
  SITE_LIMITS,
  SITE_LOCALES,
  SITE_POLICY_KINDS,
  SITE_POLICY_PATHS,
  SITE_SECTION_KINDS,
  type SiteDocument,
  type SiteEventItem,
  type SiteEventKind,
  type SiteEventPrice,
  type SiteLink,
  type SiteLocale,
  type SitePage,
  type SitePolicyKind,
  type SiteSection,
  type SiteSeo,
  type SiteText,
} from "@academorix/domain";
import { ArrowDown, ArrowUp, Plus, TrashBin } from "@gravity-ui/icons";
import {
  Button,
  Description,
  Dropdown,
  Input,
  Label,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { LifecycleChip, notify } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";
import { WebsiteEditorNotice } from "@/components/website/old-page-notice";
import { useI18n } from "@/lib/i18n";

import {
  addPage,
  isDirty,
  minorToText,
  move,
  newEvent,
  newLink,
  newSection,
  removeAt,
  replaceAt,
  sectionCurrency,
  textToMinor,
  withText,
} from "./website-editor-model";

/*
 * Settings → Website (ADR-0021 §3, row 15.22): the academy's public site — SEO, header and footer
 * menus, pages made of allow-listed sections — edited one language at a time. Save keeps a draft
 * (`PUT /marketing/site`, optimistic version); Publish puts the saved draft live. Visitors only
 * see the published copy. Owners and admins (`site.content.edit`) edit; the server re-validates.
 */

export function WebsiteEditorBody() {
  // With `sites.builder` on, one Notice points at the Website editor; off, nothing is added.
  return (
    <>
      <WebsiteEditorNotice className="mx-4 mt-3 sm:mx-5" page="website" />
      <ClassicWebsiteEditor />
    </>
  );
}

function ClassicWebsiteEditor() {
  const { t } = useI18n();
  const q = useSiteEditor();
  const [lang, setLang] = useState<SiteLocale | null>(null);

  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("console.settings.website.loading")}
      onRetry={() => void q.refetch()}
      rows={3}
    >
      {q.data ? (
        q.data.canEdit ? (
          // Remount on every new server version so the local draft restarts from what was saved.
          <Editor
            key={q.data.version}
            lang={lang ?? q.data.draft.defaultLocale}
            setLang={setLang}
            view={q.data}
          />
        ) : (
          <p className="type-small px-4 py-3 text-muted">
            {t("console.settings.website.ownersOnly")}
          </p>
        )
      ) : null}
    </PageState>
  );
}

type Edit = (doc: SiteDocument) => SiteDocument;

function Editor({
  view,
  lang,
  setLang,
}: {
  view: SiteEditorView;
  lang: SiteLocale;
  setLang: (l: SiteLocale) => void;
}) {
  const { t } = useI18n();
  const [doc, setDoc] = useState(view.draft);
  const save = useSaveSite();
  const publish = usePublishSite();
  const dirty = isDirty(doc, view.draft);
  const edit = (f: Edit) => setDoc((d) => f(d));
  const missingPolicies = SITE_POLICY_KINDS.filter(
    (k) => !doc.pages.some((p) => p.path === SITE_POLICY_PATHS[k]),
  );
  const canPublish =
    !dirty && view.version > 0 && (view.unpublishedChanges || view.published === null);

  const onSave = async () => {
    try {
      await save.mutateAsync({ version: view.version, draft: doc });
      notify.success(t("console.settings.website.saved"));
    } catch (e) {
      notify.apiError(e);
    }
  };
  const onPublish = async () => {
    try {
      await publish.mutateAsync({ version: view.version });
      notify.success(t("console.settings.website.published"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="divide-y divide-separator">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
        <span className="min-w-0 flex-1">
          {view.published === null ? (
            <LifecycleChip label={t("console.settings.website.status.notLive")} status="draft" />
          ) : view.unpublishedChanges ? (
            <LifecycleChip label={t("console.settings.website.status.changes")} status="pending" />
          ) : (
            <LifecycleChip label={t("console.settings.website.status.live")} status="published" />
          )}
        </span>
        <Button
          isDisabled={!dirty}
          isPending={save.isPending}
          size="sm"
          variant={dirty ? "primary" : "secondary"}
          onPress={() => void onSave()}
        >
          {t("console.settings.website.save")}
        </Button>
        <Button
          isDisabled={!canPublish}
          isPending={publish.isPending}
          size="sm"
          variant={canPublish ? "primary" : "secondary"}
          onPress={() => void onPublish()}
        >
          {t("console.settings.website.publish")}
        </Button>
      </div>
      {dirty ? (
        <p className="type-small px-4 py-2 text-muted sm:px-5" role="status">
          {t("console.settings.website.unsaved")}
        </p>
      ) : null}

      <div className="px-4 pt-3 sm:px-5">
        <Tabs selectedKey={lang} onSelectionChange={(k) => setLang(k as SiteLocale)}>
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("console.settings.website.language")}>
              {SITE_LOCALES.map((l) => (
                <Tabs.Tab key={l} id={l}>
                  {t.dynamic(`console.settings.website.lang.${l}`, l)}
                  {l === doc.defaultLocale ? ` · ${t("console.settings.website.default")}` : ""}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </div>

      <Group title={t("console.settings.website.seo")}>
        <SeoFields
          lang={lang}
          seo={doc.seo}
          onChange={(seo) => edit((d) => ({ ...d, seo }))}
          site
        />
      </Group>

      {(["header", "footer"] as const).map((menu) => (
        <Group key={menu} title={t.dynamic(`console.settings.website.menu.${menu}`, menu)}>
          <LinkList
            lang={lang}
            links={doc.menus[menu]}
            onChange={(links) => edit((d) => ({ ...d, menus: { ...d.menus, [menu]: links } }))}
          />
        </Group>
      ))}

      <Group title={t("console.settings.website.pages")}>
        <div className="space-y-4">
          {doc.pages.map((page, i) => (
            <PageEditor
              key={i}
              count={doc.pages.length}
              index={i}
              lang={lang}
              page={page}
              onChange={(p) => edit((d) => ({ ...d, pages: replaceAt(d.pages, i, p) }))}
              onMove={(by) => edit((d) => ({ ...d, pages: move(d.pages, i, by) }))}
              onRemove={() => edit((d) => ({ ...d, pages: removeAt(d.pages, i) }))}
            />
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              isDisabled={doc.pages.length >= SITE_LIMITS.pages}
              size="sm"
              variant="secondary"
              onPress={() => edit((d) => addPage(d) ?? d)}
            >
              <Plus aria-hidden />
              {t("console.settings.website.addPage")}
            </Button>
            <Dropdown>
              <Button
                isDisabled={doc.pages.length >= SITE_LIMITS.pages || missingPolicies.length === 0}
                size="sm"
                variant="secondary"
              >
                <Plus aria-hidden />
                {t("console.settings.website.addPolicy")}
              </Button>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu
                  aria-label={t("console.settings.website.addPolicy")}
                  disabledKeys={SITE_POLICY_KINDS.filter((k) => !missingPolicies.includes(k))}
                  onAction={(k) => edit((d) => addPolicyPage(d, k as SitePolicyKind) ?? d)}
                >
                  {SITE_POLICY_KINDS.map((k) => (
                    <Dropdown.Item
                      key={k}
                      id={k}
                      textValue={t.dynamic(`console.settings.website.policy.${k}`, k)}
                    >
                      {t.dynamic(`console.settings.website.policy.${k}`, k)}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
        </div>
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 px-4 py-4 sm:px-5">
      <h3 className="type-small font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** One language of a per-language text. */
function TextInput({
  label,
  value,
  lang,
  onChange,
  multiline,
  help,
}: {
  label: string;
  value: SiteText | undefined;
  lang: SiteLocale;
  onChange: (t: SiteText) => void;
  multiline?: boolean;
  help?: string;
}) {
  const dir = lang === "ar" ? "rtl" : "ltr";
  return (
    <TextField value={value?.[lang] ?? ""} onChange={(v) => onChange(withText(value, lang, v))}>
      <Label>{label}</Label>
      {multiline ? <TextArea dir={dir} lang={lang} rows={4} /> : <Input dir={dir} lang={lang} />}
      {help ? <Description>{help}</Description> : null}
    </TextField>
  );
}

/** A language-neutral value: a path, URL, email or phone. */
function PlainInput({
  label,
  value,
  onChange,
  help,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string;
  inputMode?: "url" | "email" | "tel";
}) {
  return (
    <TextField value={value} onChange={onChange}>
      <Label>{label}</Label>
      <Input dir="ltr" inputMode={inputMode} />
      {help ? <Description>{help}</Description> : null}
    </TextField>
  );
}

function SeoFields({
  seo,
  lang,
  onChange,
  site,
}: {
  seo: SiteSeo;
  lang: SiteLocale;
  onChange: (s: SiteSeo) => void;
  site?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3">
      <TextInput
        label={t("console.settings.website.seoTitle")}
        lang={lang}
        value={seo.title}
        onChange={(title) => onChange({ ...seo, title })}
      />
      <TextInput
        multiline
        label={t("console.settings.website.seoDescription")}
        lang={lang}
        value={seo.description}
        onChange={(description) => onChange({ ...seo, description })}
      />
      <PlainInput
        help={t("console.settings.website.ogImageHelp")}
        inputMode="url"
        label={t("console.settings.website.ogImage")}
        value={seo.ogImage ?? ""}
        onChange={(v) => onChange({ ...seo, ogImage: v.trim() || null })}
      />
      <Switch isSelected={!!seo.noIndex} onChange={(noIndex) => onChange({ ...seo, noIndex })}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>
            {site
              ? t("console.settings.website.noIndexSite")
              : t("console.settings.website.noIndexPage")}
          </Label>
        </Switch.Content>
      </Switch>
      {site ? (
        <PlainInput
          help={t("console.settings.website.googleVerificationHelp")}
          label={t("console.settings.website.googleVerification")}
          value={seo.googleVerification ?? ""}
          onChange={(v) =>
            onChange({ ...seo, googleVerification: searchConsoleToken(v) ?? (v.trim() || null) })
          }
        />
      ) : null}
    </div>
  );
}

function LinkFields({
  link,
  lang,
  onChange,
}: {
  link: SiteLink;
  lang: SiteLocale;
  onChange: (l: SiteLink) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
      <TextInput
        label={t("console.settings.website.linkLabel")}
        lang={lang}
        value={link.label}
        onChange={(label) => onChange({ ...link, label })}
      />
      <PlainInput
        help={t("console.settings.website.linkHelp")}
        label={t("console.settings.website.linkHref")}
        value={link.href}
        onChange={(href) => onChange({ ...link, href: href.trim() })}
      />
    </div>
  );
}

function RowTools({
  name,
  index,
  count,
  onMove,
  onRemove,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 gap-1">
      <Button
        isIconOnly
        aria-label={t("console.settings.website.moveUp", { name })}
        isDisabled={index === 0}
        size="sm"
        variant="ghost"
        onPress={() => onMove(-1)}
      >
        <ArrowUp aria-hidden />
      </Button>
      <Button
        isIconOnly
        aria-label={t("console.settings.website.moveDown", { name })}
        isDisabled={index === count - 1}
        size="sm"
        variant="ghost"
        onPress={() => onMove(1)}
      >
        <ArrowDown aria-hidden />
      </Button>
      <Button
        isIconOnly
        aria-label={t("console.settings.website.remove", { name })}
        size="sm"
        variant="ghost"
        onPress={onRemove}
      >
        <TrashBin aria-hidden />
      </Button>
    </div>
  );
}

function LinkList({
  links,
  lang,
  onChange,
}: {
  links: SiteLink[];
  lang: SiteLocale;
  onChange: (l: SiteLink[]) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      {links.length === 0 ? (
        <p className="type-small text-muted">{t("console.settings.website.noLinks")}</p>
      ) : null}
      {links.map((l, i) => (
        <div key={i} className="flex items-start gap-2 rounded-surface border border-separator p-3">
          <LinkFields
            lang={lang}
            link={l}
            onChange={(next) => onChange(replaceAt(links, i, next))}
          />
          <RowTools
            count={links.length}
            index={i}
            name={l.label[lang] || l.href}
            onMove={(by) => onChange(move(links, i, by))}
            onRemove={() => onChange(removeAt(links, i))}
          />
        </div>
      ))}
      <Button
        isDisabled={links.length >= SITE_LIMITS.menuLinks}
        size="sm"
        variant="secondary"
        onPress={() => onChange([...links, newLink()])}
      >
        <Plus aria-hidden />
        {t("console.settings.website.addLink")}
      </Button>
    </div>
  );
}

function PageEditor({
  page,
  index,
  count,
  lang,
  onChange,
  onMove,
  onRemove,
}: {
  page: SitePage;
  index: number;
  count: number;
  lang: SiteLocale;
  onChange: (p: SitePage) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const name = page.title[lang] || page.path;
  const setSections = (sections: SiteSection[]) => onChange({ ...page, sections });
  return (
    <div className="space-y-4 rounded-surface border border-separator p-3">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
          <TextInput
            label={t("console.settings.website.pageTitle")}
            lang={lang}
            value={page.title}
            onChange={(title) => onChange({ ...page, title })}
          />
          <PlainInput
            help={t("console.settings.website.pathHelp")}
            label={t("console.settings.website.path")}
            value={page.path}
            onChange={(path) => onChange({ ...page, path: path.trim() })}
          />
        </div>
        <RowTools count={count} index={index} name={name} onMove={onMove} onRemove={onRemove} />
      </div>

      {page.sections.map((s, j) => (
        <div key={j} className="space-y-3 rounded-surface border border-separator bg-surface p-3">
          <div className="flex items-center gap-2">
            <span className="type-small min-w-0 flex-1 font-medium">
              {t.dynamic(`console.settings.website.section.${s.kind}`, s.kind)}
            </span>
            <RowTools
              count={page.sections.length}
              index={j}
              name={t.dynamic(`console.settings.website.section.${s.kind}`, s.kind)}
              onMove={(by) => setSections(move(page.sections, j, by))}
              onRemove={() => setSections(removeAt(page.sections, j))}
            />
          </div>
          <SectionFields
            lang={lang}
            section={s}
            onChange={(next) => setSections(replaceAt(page.sections, j, next))}
          />
        </div>
      ))}

      <div className="flex flex-wrap gap-2">
        <Dropdown>
          <Button
            isDisabled={page.sections.length >= SITE_LIMITS.sectionsPerPage}
            size="sm"
            variant="secondary"
          >
            <Plus aria-hidden />
            {t("console.settings.website.addSection")}
          </Button>
          <Dropdown.Popover placement="bottom start">
            <Dropdown.Menu
              aria-label={t("console.settings.website.addSection")}
              onAction={(k) =>
                setSections([...page.sections, newSection(k as SiteSection["kind"])])
              }
            >
              {SITE_SECTION_KINDS.map((k) => (
                <Dropdown.Item
                  key={k}
                  id={k}
                  textValue={t.dynamic(`console.settings.website.section.${k}`, k)}
                >
                  {t.dynamic(`console.settings.website.section.${k}`, k)}
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </div>

      <InlineDisclosure label={t("console.settings.website.pageSeo")}>
        <div className="pt-3">
          <SeoFields
            lang={lang}
            seo={page.seo ?? {}}
            onChange={(seo) => onChange({ ...page, seo })}
          />
        </div>
      </InlineDisclosure>
    </div>
  );
}

function SectionFields({
  section: s,
  lang,
  onChange,
}: {
  section: SiteSection;
  lang: SiteLocale;
  onChange: (s: SiteSection) => void;
}) {
  const { t } = useI18n();
  const title = (required: boolean) => (
    <TextInput
      label={
        required ? t("console.settings.website.title") : t("console.settings.website.titleOptional")
      }
      lang={lang}
      value={s.title}
      onChange={(v) => onChange({ ...s, title: v } as SiteSection)}
    />
  );
  switch (s.kind) {
    case "hero":
      return (
        <div className="grid gap-3">
          {title(true)}
          <TextInput
            label={t("console.settings.website.subtitle")}
            lang={lang}
            value={s.subtitle}
            onChange={(subtitle) => onChange({ ...s, subtitle })}
          />
          {s.cta ? (
            <div className="flex items-start gap-2">
              <LinkFields lang={lang} link={s.cta} onChange={(cta) => onChange({ ...s, cta })} />
              <Button
                isIconOnly
                aria-label={t("console.settings.website.removeButton")}
                size="sm"
                variant="ghost"
                onPress={() => onChange({ kind: s.kind, title: s.title, subtitle: s.subtitle })}
              >
                <TrashBin aria-hidden />
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onPress={() => onChange({ ...s, cta: newLink() })}>
              <Plus aria-hidden />
              {t("console.settings.website.addButton")}
            </Button>
          )}
        </div>
      );
    case "text":
      return (
        <div className="grid gap-3">
          {title(false)}
          <TextInput
            multiline
            help={t("console.settings.website.bodyHelp")}
            label={t("console.settings.website.body")}
            lang={lang}
            value={s.body}
            onChange={(body) => onChange({ ...s, body })}
          />
        </div>
      );
    case "features":
      return (
        <div className="grid gap-3">
          {title(false)}
          {s.items.map((it, k) => (
            <div key={k} className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                <TextInput
                  label={t("console.settings.website.itemTitle")}
                  lang={lang}
                  value={it.title}
                  onChange={(v) =>
                    onChange({ ...s, items: replaceAt(s.items, k, { ...it, title: v }) })
                  }
                />
                <TextInput
                  label={t("console.settings.website.itemBody")}
                  lang={lang}
                  value={it.body}
                  onChange={(v) =>
                    onChange({ ...s, items: replaceAt(s.items, k, { ...it, body: v }) })
                  }
                />
              </div>
              <RowTools
                count={s.items.length}
                index={k}
                name={it.title[lang] || String(k + 1)}
                onMove={(by) => onChange({ ...s, items: move(s.items, k, by) })}
                onRemove={() => onChange({ ...s, items: removeAt(s.items, k) })}
              />
            </div>
          ))}
          <Button
            isDisabled={s.items.length >= SITE_LIMITS.featureItems}
            size="sm"
            variant="ghost"
            onPress={() => onChange({ ...s, items: [...s.items, { title: {}, body: {} }] })}
          >
            <Plus aria-hidden />
            {t("console.settings.website.addItem")}
          </Button>
        </div>
      );
    case "cta":
      return (
        <div className="grid gap-3">
          {title(true)}
          <LinkFields lang={lang} link={s.link} onChange={(link) => onChange({ ...s, link })} />
        </div>
      );
    case "contact":
      return (
        <div className="grid gap-3">
          {title(false)}
          <div className="grid gap-3 sm:grid-cols-2">
            <PlainInput
              inputMode="email"
              label={t("console.settings.website.email")}
              value={s.email ?? ""}
              onChange={(v) => onChange({ ...s, email: v.trim() || null })}
            />
            <PlainInput
              inputMode="tel"
              label={t("console.settings.website.phone")}
              value={s.phone ?? ""}
              onChange={(v) => onChange({ ...s, phone: v.trim() || null })}
            />
          </div>
          <TextInput
            label={t("console.settings.website.streetAddress")}
            lang={lang}
            value={s.address}
            onChange={(address) => onChange({ ...s, address })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label={t("console.settings.website.city")}
              lang={lang}
              value={s.city}
              onChange={(city) => onChange({ ...s, city })}
            />
            <TextInput
              label={t("console.settings.website.region")}
              lang={lang}
              value={s.region}
              onChange={(region) => onChange({ ...s, region })}
            />
            <PlainInput
              label={t("console.settings.website.postalCode")}
              value={s.postalCode ?? ""}
              onChange={(v) => onChange({ ...s, postalCode: v.trim() || null })}
            />
            <PlainInput
              help={t("console.settings.website.countryHelp")}
              label={t("console.settings.website.country")}
              value={s.country ?? ""}
              onChange={(v) => onChange({ ...s, country: v.trim().toUpperCase() || null })}
            />
          </div>
          <SocialList links={s.social ?? []} onChange={(social) => onChange({ ...s, social })} />
        </div>
      );
    case "events":
      return (
        <div className="grid gap-3">
          {title(false)}
          <p className="type-small text-muted">{t("console.settings.website.event.help")}</p>
          {s.items.map((e, k) => (
            <div
              key={k}
              className="flex items-start gap-2 rounded-surface border border-separator p-3"
            >
              <EventFields
                event={e}
                lang={lang}
                startCurrency={sectionCurrency(s.items)}
                onChange={(next) => onChange({ ...s, items: replaceAt(s.items, k, next) })}
              />
              <RowTools
                count={s.items.length}
                index={k}
                name={e.title[lang] || t("console.settings.website.event.untitled", { n: k + 1 })}
                onMove={(by) => onChange({ ...s, items: move(s.items, k, by) })}
                onRemove={() => onChange({ ...s, items: removeAt(s.items, k) })}
              />
            </div>
          ))}
          <Button
            className="justify-self-start"
            isDisabled={s.items.length >= SITE_LIMITS.eventItems}
            size="sm"
            variant="ghost"
            onPress={() => onChange({ ...s, items: [...s.items, newEvent()] })}
          >
            <Plus aria-hidden />
            {t("console.settings.website.addEvent")}
          </Button>
        </div>
      );
  }
}

/** The academy's own profile pages (https only), listed on the site and as JSON-LD `sameAs`. */
function SocialList({ links, onChange }: { links: string[]; onChange: (l: string[]) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3">
      <span className="type-small font-medium">{t("console.settings.website.social")}</span>
      {links.map((url, i) => {
        const name = t("console.settings.website.socialLink", { n: i + 1 });
        return (
          <div key={i} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <PlainInput
                help={t("console.settings.website.socialHelp")}
                inputMode="url"
                label={name}
                value={url}
                onChange={(v) => onChange(replaceAt(links, i, v.trim()))}
              />
            </div>
            <RowTools
              count={links.length}
              index={i}
              name={name}
              onMove={(by) => onChange(move(links, i, by))}
              onRemove={() => onChange(removeAt(links, i))}
            />
          </div>
        );
      })}
      <Button
        className="justify-self-start"
        isDisabled={links.length >= SITE_LIMITS.socialLinks}
        size="sm"
        variant="ghost"
        onPress={() => onChange([...links, ""])}
      >
        <Plus aria-hidden />
        {t("console.settings.website.addSocial")}
      </Button>
    </div>
  );
}

/** A venue-local wall-clock time (`YYYY-MM-DDTHH:mm`), exactly what the browser's picker gives. */
function TimeInput({
  label,
  value,
  onChange,
  help,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string;
}) {
  return (
    <TextField value={value} onChange={(v) => onChange(v.slice(0, 16))}>
      <Label>{label}</Label>
      <Input dir="ltr" type="datetime-local" />
      {help ? <Description>{help}</Description> : null}
    </TextField>
  );
}

/** A price typed as an amount and kept as integer minor units. */
function PriceInput({
  price,
  onChange,
}: {
  price: SiteEventPrice;
  onChange: (p: SiteEventPrice) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState(() => minorToText(price.amountMinor, price.currency));
  // What was typed stays while it still means the stored amount ("12." while typing "12.5").
  const shown =
    (textToMinor(text, price.currency) ?? 0) === price.amountMinor
      ? text
      : minorToText(price.amountMinor, price.currency);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        value={shown}
        onChange={(v) => {
          const amountMinor = textToMinor(v, price.currency);
          if (amountMinor === null && v.trim() !== "") return;
          setText(v);
          onChange({ ...price, amountMinor: amountMinor ?? 0 });
        }}
      >
        <Label>{t("console.settings.website.event.price")}</Label>
        <Input className="tabular-nums" dir="ltr" inputMode="decimal" />
        <Description>{t("console.settings.website.event.priceHelp")}</Description>
      </TextField>
      <PlainInput
        help={t("console.settings.website.event.currencyHelp")}
        label={t("console.settings.website.event.currency")}
        value={price.currency}
        onChange={(v) =>
          onChange({
            ...price,
            currency: v
              .replace(/[^a-z]/gi, "")
              .slice(0, 3)
              .toUpperCase(),
          })
        }
      />
    </div>
  );
}

function Toggle({
  label,
  isSelected,
  onChange,
}: {
  label: string;
  isSelected: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Switch isSelected={isSelected} onChange={onChange}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label>{label}</Label>
      </Switch.Content>
    </Switch>
  );
}

/** One public event: the academy's own words only, never a person. */
function EventFields({
  event: e,
  lang,
  startCurrency,
  onChange,
}: {
  event: SiteEventItem;
  lang: SiteLocale;
  /** The currency a newly shown price starts in. */
  startCurrency: string;
  onChange: (e: SiteEventItem) => void;
}) {
  const { t } = useI18n();
  const kind = (k: SiteEventKind) => t.dynamic(`console.settings.website.event.kind.${k}`, k);
  return (
    <div className="grid min-w-0 flex-1 gap-3">
      <Dropdown>
        <Button className="justify-self-start" size="sm" variant="secondary">
          {t("console.settings.website.event.type")}: {kind(e.type)}
        </Button>
        <Dropdown.Popover placement="bottom start">
          <Dropdown.Menu
            aria-label={t("console.settings.website.event.type")}
            onAction={(k) => onChange({ ...e, type: k as SiteEventKind })}
          >
            {SITE_EVENT_KINDS.map((k) => (
              <Dropdown.Item key={k} id={k} textValue={kind(k)}>
                {kind(k)}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <TextInput
        label={t("console.settings.website.event.title")}
        lang={lang}
        value={e.title}
        onChange={(v) => onChange({ ...e, title: v })}
      />
      <TextInput
        multiline
        label={t("console.settings.website.event.description")}
        lang={lang}
        value={e.description}
        onChange={(description) => onChange({ ...e, description })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TimeInput
          help={t("console.settings.website.event.timeHelp")}
          label={t("console.settings.website.event.startsAt")}
          value={e.startsAt}
          onChange={(startsAt) => onChange({ ...e, startsAt })}
        />
        <TimeInput
          label={t("console.settings.website.event.endsAt")}
          value={e.endsAt}
          onChange={(endsAt) => onChange({ ...e, endsAt })}
        />
        <TextInput
          label={t("console.settings.website.event.venue")}
          lang={lang}
          value={e.venue}
          onChange={(venue) => onChange({ ...e, venue })}
        />
        <TextInput
          label={t("console.settings.website.streetAddress")}
          lang={lang}
          value={e.address}
          onChange={(address) => onChange({ ...e, address })}
        />
        <TextInput
          label={t("console.settings.website.city")}
          lang={lang}
          value={e.city}
          onChange={(city) => onChange({ ...e, city })}
        />
        <PlainInput
          help={t("console.settings.website.countryHelp")}
          label={t("console.settings.website.country")}
          value={e.country ?? ""}
          onChange={(v) => onChange({ ...e, country: v.trim().toUpperCase() || null })}
        />
      </div>
      <Toggle
        isSelected={!!e.price}
        label={t("console.settings.website.event.priced")}
        onChange={(on) =>
          onChange({ ...e, price: on ? { amountMinor: 0, currency: startCurrency } : null })
        }
      />
      {e.price ? (
        <PriceInput price={e.price} onChange={(price) => onChange({ ...e, price })} />
      ) : null}
      <PlainInput
        help={t("console.settings.website.event.bookingHelp")}
        label={t("console.settings.website.event.bookingUrl")}
        value={e.bookingUrl ?? ""}
        onChange={(v) => onChange({ ...e, bookingUrl: v.trim() || null })}
      />
      <Toggle
        isSelected={!!e.cancelled}
        label={t("console.settings.website.event.cancelled")}
        onChange={(cancelled) => onChange({ ...e, cancelled })}
      />
    </div>
  );
}
