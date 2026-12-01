import { isApiError, stableErrorCode } from "@academorix/api";
import {
  useApproveWidgetConnect,
  useDeclineWidgetConnect,
  useWidgetConnectPreview,
} from "@academorix/api/react";
import type { WidgetConnectPreviewWire } from "@academorix/domain";
import { Check, Xmark } from "@gravity-ui/icons";
import { Button, Checkbox, Label, Spinner } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router";

import { formatDateTime } from "@/components/dashboard/format";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { EmptyState, ErrorState, Notice, SuccessState, notify } from "@/components/platform";
import { ArrowLink } from "@/components/platform/arrow-link";
import { ExternalLink } from "@/components/platform/external-link";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { WebsiteStrings } from "../website-strings";
import {
  approvalView,
  connectCodeFrom,
  connectPath,
  connectPlatformFrom,
  isolated,
  shopHost,
  type ApprovalView,
} from "./connect-model";
import { useWidgetT } from "./strings";
import { credentialSearch } from "@/functions/link-credentials";

/*
 * Routes: /connect/wordpress and /connect/shopify (canvas EmbedWordPress and EmbedShopify,
 * "Connect: an admin says yes"). The plugin or app asked to connect a shop; the address it opened
 * carries a one-time request code (`?code=…`, 10 minutes, single use).
 *
 * The page lives in the CONSOLE, not on the academy's public site host: the session cookie is the
 * console's, and a site host never sets or reads it. Signed out, the normal sign-in brings the
 * person back to this exact address. Opening the address changes nothing: Allow is a button, the
 * server checks `site.content.edit` and says who may (`canManage`), and the request answers once.
 *
 *   Allow    adds the shop's address to the allowed sites of a new key (audited)
 *   Cancel   the plugin reads "declined"
 *
 * The board's look: the signed-in person (official photo), the question, three lines (a plain tick,
 * a plain cross), Cancel (outlined) and Allow, then the note on removing it.
 */

export function ConnectApprovalRoute() {
  return (
    <WebsiteStrings>
      <ConnectApproval />
    </WebsiteStrings>
  );
}

function ConnectApproval() {
  const w = useWidgetT();
  const { platform: param } = useParams();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status, me } = useConsoleSession();
  const platform = connectPlatformFrom(param);
  // The address as it was opened: kept, so the sign-in's return trip can't change what is read.
  // ACA-2952: the code was taken out of the fragment at boot and is held for this page.
  const [code] = useState(() => connectCodeFrom(credentialSearch(pathname, search)));
  const signedIn = status === "ready" && !!me;
  const preview = useWidgetConnectPreview(platform ? code : null, signedIn);

  // Signed out: the normal sign-in, which comes back to this exact request.
  useEffect(() => {
    if (status === "signed_out" && platform && code)
      void navigate(`/sign-in?next=${encodeURIComponent(connectPath(platform, code))}`, {
        replace: true,
      });
  }, [status, platform, code, navigate]);

  let body: ReactNode;
  if (!platform || !code) body = <Missing view="notFound" />;
  else if (status === "ready" && !me) body = <Missing view="denied" />;
  else if (!signedIn || preview.isPending) body = <Loading />;
  else if (preview.isError) {
    const e = preview.error;
    body = isApiError(e, "not_found") ? (
      <Missing view="notFound" />
    ) : stableErrorCode(e) === "marketing_website_widgets_are_not_available" ? (
      <Missing view="off" />
    ) : (
      <ErrorState error={e} onRetry={() => void preview.refetch()} />
    );
  } else body = <Answer code={code} preview={preview.data} />;

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4 sm:p-6">
      <title>{w("console.website.widgets.connect.docTitle")}</title>
      <div className="flex w-full max-w-[480px] flex-col gap-4">{body}</div>
    </main>
  );
}

function Loading() {
  const t = useT();
  return (
    <div className="flex items-center gap-3" role="status">
      <Spinner size="sm" />
      <p className="type-small">{t("console.state.loading")}</p>
    </div>
  );
}

/** The brand illustration of each closed state (ui.md: empty, error and no-access states draw one). */
const VIEW_ILLUSTRATION = {
  notFound: "empty-inbox",
  denied: "security",
  off: "security",
  expired: "empty-schedule",
  declined: "security",
  closed: "empty-inbox",
} as const;

/**
 * A closed state: the platform's EmptyState (brand illustration, one title, one reason) with the way
 * on; an approved one is the platform's SuccessState (what was done, what comes next, the link).
 */
function Message({
  view,
  vars,
  children,
}: {
  view: keyof typeof VIEW_ILLUSTRATION | "done";
  vars?: Record<string, string>;
  children?: ReactNode;
}) {
  const w = useWidgetT();
  const title = w(`console.website.widgets.connect.${view}.title`, vars);
  const body = w(`console.website.widgets.connect.${view}.body`, vars);
  return (
    <section aria-label={title} data-view={view}>
      {view === "done" ? (
        <SuccessState
          links={[
            {
              label: w("console.website.widgets.connect.manage"),
              to: "/website/widgets?tab=keys",
            },
          ]}
          next={body}
          title={title}
        >
          {children}
        </SuccessState>
      ) : (
        <EmptyState
          action={children}
          className="py-6"
          illustration={VIEW_ILLUSTRATION[view]}
          title={title}
          why={body}
        />
      )}
    </section>
  );
}

function Missing({ view }: { view: "notFound" | "denied" | "off" }) {
  return <Message view={view} />;
}

/** The request as the server describes it: the question, or why it can't be answered. */
function Answer({ code, preview }: { code: string; preview: WidgetConnectPreviewWire }) {
  const w = useWidgetT();
  const view: ApprovalView = approvalView(preview);
  const vars = { shop: isolated(shopHost(preview.shop)), academy: preview.academyName };
  if (view === "ask") return <Ask code={code} preview={preview} />;
  if (view === "done")
    return (
      <Message vars={vars} view="done">
        {preview.backTo ? (
          <ExternalLink button="primary" href={preview.backTo}>
            {w("console.website.widgets.connect.done.back")}
          </ExternalLink>
        ) : null}
      </Message>
    );
  return <Message vars={vars} view={view} />;
}

/** The board: who is signed in, the question, three lines, Cancel and Allow, and the note. */
function Ask({ code, preview }: { code: string; preview: WidgetConnectPreviewWire }) {
  const t = useT();
  const w = useWidgetT();
  const { me } = useConsoleSession();
  const approve = useApproveWidgetConnect();
  const decline = useDeclineWidgetConnect();
  const [limit, setLimit] = useState(false);
  // The approver's own choice, off until ticked: without it the shop's side sees no name.
  const [showName, setShowName] = useState(false);
  const host = isolated(shopHost(preview.shop));
  const name = me ? `${me.user.firstName} ${me.user.lastName}`.trim() : "";
  const role = me?.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, me.consoleRole)
    : "";
  const busy = approve.isPending || decline.isPending;

  const lines = [
    {
      icon: Check,
      key: preview.alreadyConnected
        ? "console.website.widgets.connect.ask.addsExisting"
        : "console.website.widgets.connect.ask.adds",
    },
    { icon: Check, key: "console.website.widgets.connect.ask.shows" },
    { icon: Xmark, key: "console.website.widgets.connect.ask.reads" },
  ] as const;

  return (
    <section aria-labelledby="connect-title" className="flex flex-col gap-4" data-view="ask">
      <div className="flex items-center gap-3">
        <StaffAvatar
          decorative
          className="size-10"
          name={name}
          role="admin"
          userId={me?.user.id ?? null}
        />
        <span className="flex min-w-0 flex-col gap-1">
          <b className="type-small font-semibold!">
            {w("console.website.widgets.connect.ask.signedInAs", { name })}
          </b>
          <span className="type-caption text-muted">
            {w("console.website.widgets.connect.ask.role", {
              role,
              academy: preview.academyName,
            })}
          </span>
        </span>
      </div>
      <h1 className="type-h3 text-pretty" id="connect-title">
        {w("console.website.widgets.connect.ask.question", { shop: host })}
      </h1>
      <ul className="type-small flex flex-col gap-2">
        {lines.map((l) => (
          <li key={l.key} className="flex items-start gap-2">
            <l.icon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{w(l.key, { shop: host, key: preview.keyName })}</span>
          </li>
        ))}
      </ul>
      {/* The ask is unauthenticated: who asked (the shop's host) and when, before anything is granted. */}
      <p className="type-caption text-muted" data-testid="connect-asked">
        {w("console.website.widgets.connect.ask.asked", {
          shop: host,
          date: formatDateTime(preview.requestedAt),
        })}
      </p>
      {/* Where the request came from, as the server saw it: a coarse country, never an address. */}
      <p className="type-caption text-muted" data-testid="connect-region">
        {preview.requestRegion
          ? w("console.website.widgets.connect.ask.region", {
              region: isolated(preview.requestRegion),
            })
          : w("console.website.widgets.connect.ask.regionUnknown")}
      </p>
      <Checkbox isDisabled={busy} isSelected={showName} onChange={setShowName}>
        <Checkbox.Content className="flex items-start gap-2">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="flex flex-col gap-1">
            <Label className="type-small">
              {w("console.website.widgets.connect.ask.showName")}
            </Label>
            <span className="type-caption text-muted">
              {w("console.website.widgets.connect.ask.showNameHelp")}
            </span>
          </span>
        </Checkbox.Content>
      </Checkbox>
      {limit ? (
        <Notice
          actions={
            <ArrowLink to="/website/widgets?tab=keys">
              {w("console.website.widgets.connect.ask.openKeys")}
            </ArrowLink>
          }
          kind="warning"
        >
          {w("console.website.widgets.connect.ask.limit")}
        </Notice>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          isDisabled={busy}
          size="sm"
          variant="outline"
          onPress={() => decline.mutate({ code }, { onError: (e) => notify.apiError(e) })}
        >
          {w("console.website.widgets.connect.ask.cancel")}
        </Button>
        <span className="grow" />
        <Button
          isPending={approve.isPending}
          size="sm"
          onPress={() => {
            setLimit(false);
            approve.mutate(
              { code, showApproverName: showName },
              {
                onError: (e) => {
                  if (stableErrorCode(e) === "marketing_widget_key_limit") setLimit(true);
                  else notify.apiError(e);
                },
              },
            );
          }}
        >
          {w("console.website.widgets.connect.ask.allow")}
        </Button>
      </div>
      <span className="type-caption text-muted">
        {w("console.website.widgets.connect.ask.note")}
      </span>
    </section>
  );
}
