import {
  useDiscardSiteTeams,
  usePublishSiteTeams,
  useSiteTeams,
  useStageSiteTeams,
} from "@academorix/api/react";
import type { SiteTeamStageInput } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowLeft, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import { useNavigate } from "react-router";

import { PageHeader } from "@/components/dashboard/ui";
import { ErrorState, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { TeamSwitchesTable, TeamsPublicPreview } from "./team-switches";
import { siteOrigin } from "./website-model";
import { WebsiteStrings } from "./website-strings";

/*
 * Teams, Website (board TeamWebsiteSwitches): which teams the academy's website shows and what of
 * each (the team, its coach, its timetable, its results). A switch stages a change; Publish changes
 * puts them on the site, Discard drops them. The server decides who may stage (`canEdit`, a row's
 * `editable`), what a coach's own answer allows and that an under-9 group never shows results; the
 * screen draws it. Route: /teams/website, opened from the Teams page's Website button.
 */
export function TeamsWebsiteRoute() {
  return (
    <WebsiteStrings>
      <TeamsWebsitePage />
    </WebsiteStrings>
  );
}

const SITES_APEX = (import.meta.env.VITE_SITES_APEX as string | undefined) ?? null;
const SITES_ORIGIN = (import.meta.env.VITE_SITES_PREVIEW_ORIGIN as string | undefined) ?? null;

function TeamsWebsitePage() {
  const t = useT();
  const navigate = useNavigate();
  const { tenant } = useTenant();
  const q = useSiteTeams();
  const stage = useStageSiteTeams();
  const discard = useDiscardSiteTeams();
  const publish = usePublishSiteTeams();
  const busy = stage.isPending || discard.isPending || publish.isPending;
  const title = t("console.website.teams.heading");
  const view = q.data;
  const origin = siteOrigin(tenant?.slug, SITES_APEX, SITES_ORIGIN);
  const host = origin ? new URL(origin).host : null;

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6">
      <title>{title}</title>
      <PageHeader
        actions={
          <>
            <Button size="sm" variant="ghost" onPress={() => void navigate("/teams")}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.website.teams.back")}
            </Button>
            <Button size="sm" variant="secondary" onPress={() => void navigate("/website")}>
              <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.website.teams.preview")}
            </Button>
          </>
        }
        description={
          view
            ? t("console.website.teams.summary", {
                academy: tenant?.name ?? "",
                shown: view.shown,
                total: view.total,
              })
            : undefined
        }
        title={title}
      />
      {q.isPending ? (
        <div aria-busy className="grid gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : q.isError || !view ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <TeamSwitchesTable
            isBusy={busy}
            view={view}
            onDiscard={() =>
              discard.mutate(
                {},
                {
                  onSuccess: () => notify.success(t("console.website.teams.discarded")),
                  onError: (e) => notify.apiError(e),
                },
              )
            }
            onPublish={() =>
              publish.mutate(
                {},
                {
                  onSuccess: () => notify.success(t("console.website.teams.published")),
                  onError: (e) => notify.apiError(e),
                },
              )
            }
            onStage={(change: SiteTeamStageInput) =>
              stage.mutate({ changes: [change] }, { onError: (e) => notify.apiError(e) })
            }
          />
          <TeamsPublicPreview host={host} view={view} />
        </div>
      )}
    </div>
  );
}
