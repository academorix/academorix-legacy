import { isApiError, stableErrorCode } from "@academorix/api";
import {
  useApproveWidgetConnect,
  useDeclineWidgetConnect,
  useWidgetConnectPreview,
} from "@academorix/api/react";
import type { WidgetConnectPreviewWire } from "@academorix/domain";
import { CircleCheck, CircleXmark, Clock, Lock, Magnifier } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { ErrorState, Notice, notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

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
 * The board's look: the signed-in person (official photo), the question, three lines, Cancel and
 * Allow, then the note on removing it.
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
  const { search } = useLocation();
  const navigate = useNavigate();
  const { status, me } = useConsoleSession();
  const platform = connectPlatformFrom(param);
  // The address as it was opened: kept, so the sign-in's return trip can't change what is read.
  const [code] = useState(() => connectCodeFrom(search));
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

const VIEW_ICON = {
  notFound: Magnifier,
  denied: Lock,
  off: Lock,
  expired: Clock,
  declined: CircleXmark,
  closed: CircleXmark,
  done: CircleCheck,
} as const;

/** A closed state: an icon, one title, one reason, and the way on. */
function Message({
  view,
  vars,
  children,
}: {
  view: keyof typeof VIEW_ICON;
  vars?: Record<string, string>;
  children?: ReactNode;
}) {
  const w = useWidgetT();
  const Icon = VIEW_ICON[view];
  return (
    <section aria-labelledby="connect-title" className="flex flex-col gap-3" data-view={view}>
      <span
        className={
          view === "done"
            ? "grid size-10 place-items-center rounded-full bg-success-soft text-success-soft-foreground"
            : "grid size-10 place-items-center rounded-full bg-surface-secondary text-muted"
        }
      >
        <Icon aria-hidden className="size-5" />
      </span>
      <h1 className="type-h3" id="connect-title">
        {w(`console.website.widgets.connect.${view}.title`, vars)}
      </h1>
      <p className="type-small text-pretty text-muted">
        {w(`console.website.widgets.connect.${view}.body`, vars)}
      </p>
      {children}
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
        <div className="flex flex-wrap items-center gap-3">
          {preview.backTo ? (
            <ExternalLink button="primary" href={preview.backTo}>
              {w("console.website.widgets.connect.done.back")}
            </ExternalLink>
          ) : null}
          <Link
            className="type-small font-semibold! text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            to="/website/widgets?tab=keys"
          >
            {w("console.website.widgets.connect.manage")}
          </Link>
        </div>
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
  const host = isolated(shopHost(preview.shop));
  const name = me ? `${me.user.firstName} ${me.user.lastName}`.trim() : "";
  const role = me?.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, me.consoleRole)
    : "";
  const busy = approve.isPending || decline.isPending;

  const lines = [
    {
      icon: CircleCheck,
      key: preview.alreadyConnected
        ? "console.website.widgets.connect.ask.addsExisting"
        : "console.website.widgets.connect.ask.adds",
      tone: "text-success",
    },
    {
      icon: CircleCheck,
      key: "console.website.widgets.connect.ask.shows",
      tone: "text-success",
    },
    { icon: CircleXmark, key: "console.website.widgets.connect.ask.reads", tone: "text-muted" },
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
        <span className="flex min-w-0 flex-col gap-0.5">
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
            <l.icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${l.tone}`} />
            <span>{w(l.key, { shop: host, key: preview.keyName })}</span>
          </li>
        ))}
      </ul>
      {limit ? (
        <Notice
          actions={
            <Link
              className="type-small font-semibold! text-link underline"
              to="/website/widgets?tab=keys"
            >
              {w("console.website.widgets.connect.ask.openKeys")}
            </Link>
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
          variant="ghost"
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
              { code },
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
