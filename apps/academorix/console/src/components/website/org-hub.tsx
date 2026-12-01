import { useOrgSiteHub, useSaveOrgSiteHub } from "@academorix/api/react";
import type { Account, OrgHubSettingsWire } from "@academorix/domain";
import { ArrowRight, CircleCheck, Clock, Globe } from "@gravity-ui/icons";
import { Button, Checkbox, Description, Input, Label, Skeleton, TextField } from "@heroui/react";
import { useOne, type HttpError } from "@refinedev/core";
import { Suspense, useState } from "react";
import { useNavigate } from "react-router";

import { PageHeader } from "@/components/dashboard/ui";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { ExternalLink, ExternalMark } from "@/components/platform/external-link";
import { useT } from "@/components/i18n/i18n";

import { Toggle } from "./fields";
import { HubAddress } from "./hub-domain";
import { WebsiteStrings } from "./website-strings";

/*
 * An organisation's website hub (board SiteOrgHub, "Set up in the organisation"; owner decision
 * BL 2.12): one page at `<slug>.sites.academorix.com` listing the organisation's academies that
 * have a published website, with links to each. Route: /website/hub (the signed-in member's
 * current organisation). Three states as the board draws them: the hub with its academies, no
 * academy published yet ("Open Website"), and one academy only (the address forwards to its
 * site). The organisation's owners and admins change it (`canEdit`, the server's answer); the
 * academies listed are those in the member's reach with a published site, checked again on save.
 *
 * `OrgHubRow` is the hub's row on the Website page ("<org> hub · Edit the hub").
 */

/** The member's current organisation (the `account` resource), or null while it loads. */
function useCurrentOrganization() {
  const account = useOne<Account, HttpError>({
    resource: "account",
    id: "current",
    errorNotification: false,
  });
  return account.result ?? null;
}

export function OrgHubRoute() {
  return (
    <WebsiteStrings>
      <OrgHubPage />
    </WebsiteStrings>
  );
}

function OrgHubPage() {
  const t = useT();
  const org = useCurrentOrganization();
  const q = useOrgSiteHub(org?.id ?? null);
  const title = t("console.website.hub.title");
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <title>{title}</title>
      <PageHeader
        description={
          q.data ? t("console.website.hub.orgLine", { name: q.data.organization.name }) : undefined
        }
        title={title}
      />
      {!org || q.isPending ? (
        <div aria-busy className="grid gap-3">
          <Skeleton className="h-16 w-full rounded-surface" />
          <Skeleton className="h-40 w-full rounded-surface" />
        </div>
      ) : q.isError || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <OrgHubPanel key={q.data.organization.id} view={q.data} />
          <HubAddress key={`${q.data.organization.id}:address`} view={q.data} />
        </>
      )}
    </div>
  );
}

function OrgHubPanel({ view }: { view: OrgHubSettingsWire }) {
  const t = useT();
  const navigate = useNavigate();
  const save = useSaveOrgSiteHub();
  const [enabled, setEnabled] = useState(view.enabled);
  const [slug, setSlug] = useState(view.slug);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(view.academies.filter((a) => a.listed).map((a) => a.tenantId)),
  );
  const published = view.academies.filter((a) => a.published);
  const live = view.enabled && view.publishedAt !== null;
  const readOnly = !view.canEdit;
  const host = view.host ?? `${slug}.${view.apex}`;

  const publish = () =>
    save.mutate(
      {
        organizationId: view.organization.id,
        enabled,
        slug: slug.trim(),
        academyIds: view.academies
          .filter((a) => a.published && chosen.has(a.tenantId))
          .map((a) => a.tenantId),
      },
      {
        onSuccess: (next) =>
          notify.success(
            next.enabled ? t("console.website.hub.published") : t("console.website.hub.saved"),
          ),
        onError: (e) => notify.apiError(e),
      },
    );

  return (
    <section
      aria-labelledby="org-hub-title"
      className="grid gap-5 rounded-surface border border-separator bg-surface p-5"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid min-w-0 flex-1 gap-1">
          <h2 className="type-h3" id="org-hub-title">
            {t("console.website.hub.title")}
          </h2>
          <span className="type-caption text-muted">
            {t("console.website.hub.orgLine", { name: view.organization.name })}
          </span>
        </span>
        {live ? (
          <StatusChip icon={CircleCheck} label={t("console.website.hub.live")} tone="success" />
        ) : null}
      </header>

      <Toggle
        help={
          view.mode === "forward"
            ? t("console.website.hub.forwardHelp")
            : t("console.website.hub.publishHelp")
        }
        isDisabled={readOnly || published.length === 0}
        isSelected={enabled}
        label={t("console.website.hub.publish")}
        onChange={setEnabled}
      />

      {published.length === 0 ? (
        // No academy of the organisation has a published website: nothing to list yet.
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={() => void navigate("/website")}>
              {t("console.website.hub.openWebsite")}
            </Button>
          }
          kind="info"
        >
          {t("console.website.hub.nonePublished")}
        </Notice>
      ) : view.mode === "forward" && view.forwardsTo ? (
        // One academy only: the hub address forwards to its website.
        <dl className="grid gap-3">
          <div className="grid gap-1">
            <dt className="type-caption text-muted">{t("console.website.hub.hubAddress")}</dt>
            <dd className="type-small font-mono!" dir="ltr">
              {host}
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="type-caption text-muted">{t("console.website.hub.forwardsTo")}</dt>
            <dd className="type-small flex items-center gap-1.5 font-mono!" dir="ltr">
              <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              {view.forwardsTo}
            </dd>
          </div>
          <p className="type-caption text-muted">{t("console.website.hub.secondAppears")}</p>
        </dl>
      ) : null}

      {published.length > 0 ? (
        <>
          <TextField
            isDisabled={readOnly}
            maxLength={32}
            value={slug}
            onChange={(v) => setSlug(v.toLowerCase())}
          >
            <Label className="type-small font-semibold!">{t("console.website.hub.address")}</Label>
            <span className="flex items-center gap-1" dir="ltr">
              <Input className="min-w-0 flex-1 font-mono" />
              <span className="type-small shrink-0 font-mono! text-muted">.{view.apex}</span>
            </span>
            <Description>{t("console.website.hub.addressHelp")}</Description>
          </TextField>

          <fieldset className="grid gap-2">
            <legend className="type-small mb-1 font-semibold!">
              {t("console.website.hub.academies")}
            </legend>
            <ul className="flex flex-col gap-1 rounded-surface border border-separator p-1.5">
              {view.academies.map((a) => (
                <li key={a.tenantId} className="rounded-control px-2 py-1.5">
                  <Checkbox
                    className="w-full"
                    isDisabled={readOnly || !a.published}
                    isSelected={a.published && chosen.has(a.tenantId)}
                    onChange={(on) =>
                      setChosen((s) => {
                        const n = new Set(s);
                        if (on) n.add(a.tenantId);
                        else n.delete(a.tenantId);
                        return n;
                      })
                    }
                  >
                    <Checkbox.Content className="flex w-full flex-wrap items-center gap-2">
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="type-small min-w-0 flex-1 font-medium!">{a.name}</span>
                      {a.published ? (
                        <StatusChip
                          icon={Globe}
                          label={t("console.website.hub.sitePublished")}
                          tone="success"
                        />
                      ) : (
                        <StatusChip
                          icon={Clock}
                          label={t("console.website.hub.noSite")}
                          tone="default"
                        />
                      )}
                    </Checkbox.Content>
                  </Checkbox>
                </li>
              ))}
            </ul>
            <p className="type-caption text-muted">{t("console.website.hub.academiesHelp")}</p>
          </fieldset>

          {readOnly ? (
            <Notice kind="info">{t("console.website.hub.readOnly")}</Notice>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {live ? (
                <ExternalLink button="secondary" href={`https://${host}/`}>
                  {t("console.website.hub.preview")}
                </ExternalLink>
              ) : (
                <Button isDisabled variant="secondary">
                  {t("console.website.hub.preview")}
                  <ExternalMark />
                </Button>
              )}
              <Button isPending={save.isPending} onPress={publish}>
                {t("console.website.hub.publishButton")}
              </Button>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

/**
 * The hub's row on the Website page (board SiteOrgHub "Where it opens from"): "<org> hub",
 * its address and state, and "Edit the hub". Nothing for a member outside any organisation hub
 * they may change.
 */
export function OrgHubRow() {
  // Shown on Settings → Website, outside the editor: load the website's strings part here.
  return (
    <Suspense fallback={null}>
      <WebsiteStrings>
        <HubRow />
      </WebsiteStrings>
    </Suspense>
  );
}

function HubRow() {
  const t = useT();
  const navigate = useNavigate();
  const org = useCurrentOrganization();
  const q = useOrgSiteHub(org?.id ?? null);
  const v = q.data;
  if (!v || !v.canEdit) return null;
  const host = v.host ?? `${v.slug}.${v.apex}`;
  const live = v.enabled && v.publishedAt !== null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-surface border border-separator bg-surface px-3 py-2.5">
      <span className="grid min-w-0 flex-1 gap-1">
        <b className="type-small">
          {t("console.website.hub.rowName", { name: v.organization.name })}
        </b>
        <span className="type-caption text-muted">
          <bdi className="font-mono" dir="ltr">
            {host}
          </bdi>
          {" · "}
          {live ? t("console.website.hub.statusPublished") : t("console.website.hub.statusOff")}
        </span>
      </span>
      <Button size="sm" variant="secondary" onPress={() => void navigate("/website/hub")}>
        {t("console.website.hub.edit")}
      </Button>
    </div>
  );
}
