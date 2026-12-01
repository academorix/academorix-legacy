import type { ApiKey, ApiKeysView, OversightSession } from "@academorix/oversight-api";
import {
  useApiKeys,
  useIntentKey,
  useRevokeApiKey,
  useRotateApiKey,
} from "@academorix/oversight-api/react";
import { Ellipsis, Plus } from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label } from "@heroui/react";
import { useState } from "react";

import { QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { CreateApiKeySheet } from "@/components/settings/api-key-sheet";
import { OneTimeSecretDialog, useOneTimeSecret } from "@/components/settings/one-time-secret";
import { Ltr, SettingsPage, StateChip, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import { activeCount, createState, endOf, rowActions } from "@/functions/api-keys.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings: API keys (spec section 4, SETTINGS). The keys an authority gives to what talks to it without a
 * person: an academy's software sending its figures and the authority's own GIS reading the map's layers.
 * A key's secret is shown once, in the one-time dialog, when it is made or replaced, and never again: no
 * read carries it and nothing here keeps it (not the address, not storage, not a log, not the query cache).
 * A lost key is revoked and replaced. Revoking is for good and asks first.
 */

type Ask = { kind: "revoke" | "rotate"; key: ApiKey } | null;

const TONE = { active: "done", revoked: "off", expired: "waiting" } as const;

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function KeyNameCell({ row }: { row: ApiKey }) {
  const { t } = useI18n();
  return (
    <span className="block min-w-0 leading-tight">
      <span className="block font-medium">{row.name}</span>
      <span className="block text-xs text-muted">
        <Ltr>{`${row.prefix}…`}</Ltr>
        {row.rotatedFrom ? ` · ${t("oversight.apikeys.replaces")}` : ""}
      </span>
    </span>
  );
}
const keyNameOf = (k: ApiKey) => <KeyNameCell row={k} />;

function KeyScopesCell({ row }: { row: ApiKey }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      {row.scopes.map((s) => (
        <Chip key={s} size="sm" variant="soft">
          <Chip.Label>{t(`oversight.apikeys.scope.${s}`)}</Chip.Label>
        </Chip>
      ))}
    </span>
  );
}
const keyScopesOf = (k: ApiKey) => <KeyScopesCell row={k} />;

function KeyStateCell({ row }: { row: ApiKey }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  return (
    <span className="block space-y-0.5">
      <StateChip label={t(`oversight.apikeys.state.${row.state}`)} tone={TONE[row.state]} />
      {row.state === "revoked" && row.revokedAt ? (
        <span className="block text-xs text-muted">
          {t("oversight.apikeys.revokedOn", {
            date: date(row.revokedAt),
            by: row.revokedBy ? text(row.revokedBy.name) : t("oversight.apikeys.bySystem"),
          })}
        </span>
      ) : null}
    </span>
  );
}
const keyStateOf = (k: ApiKey) => <KeyStateCell row={k} />;

function KeyLastUsedCell({ row, now }: { row: ApiKey; now: string }) {
  const { t } = useI18n();
  const { date, time, ago } = useFmt();
  return row.lastUsedAt ? (
    <span title={`${date(row.lastUsedAt)} ${time(row.lastUsedAt)}`}>
      {ago(row.lastUsedAt, now)}
    </span>
  ) : (
    <span className="text-muted">{t("oversight.apikeys.neverUsed")}</span>
  );
}
// "Now" is the session's, so the cell is made for it once per page.
const keyLastUsedOf = (now: string) => (k: ApiKey) => <KeyLastUsedCell now={now} row={k} />;

function KeyEndsCell({ row, now }: { row: ApiKey; now: string }) {
  const { t } = useI18n();
  const { date } = useFmt();
  const end = endOf(row, now);
  if (end === "never" || row.expiresAt === null)
    return <span className="text-muted">{t("oversight.apikeys.neverEnds")}</span>;
  return end === "soon" ? (
    <StateChip
      label={t("oversight.apikeys.endsSoon", { date: date(row.expiresAt) })}
      tone="waiting"
    />
  ) : (
    date(row.expiresAt)
  );
}
const keyEndsOf = (now: string) => (k: ApiKey) => <KeyEndsCell now={now} row={k} />;

function KeyActionsCell({
  row,
  manage,
  onAsk,
}: {
  row: ApiKey;
  manage: boolean;
  onAsk: (ask: Exclude<Ask, null>) => void;
}) {
  const { t } = useI18n();
  const can = rowActions(row, manage);
  if (!can.rotate && !can.revoke) return null;
  return (
    <MenuButton
      label={t("oversight.apikeys.more", { name: row.name })}
      renderTrigger={(open) => (
        <IconButton label={t("oversight.apikeys.more", { name: row.name })} onPress={open}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => {
        if (key === "rotate") onAsk({ kind: "rotate", key: row });
        if (key === "revoke") onAsk({ kind: "revoke", key: row });
      }}
    >
      {can.rotate ? (
        <Dropdown.Item id="rotate" textValue={t("oversight.apikeys.rotate.action")}>
          <Label>{t("oversight.apikeys.rotate.action")}</Label>
        </Dropdown.Item>
      ) : null}
      {can.revoke ? (
        <Dropdown.Item
          id="revoke"
          textValue={t("oversight.apikeys.revoke.action")}
          variant="danger"
        >
          <Label>{t("oversight.apikeys.revoke.action")}</Label>
        </Dropdown.Item>
      ) : null}
    </MenuButton>
  );
}
// What a row's menu does is the page's, so the cell is made for it once per page.
const keyActionsOf = (manage: boolean, onAsk: (ask: Exclude<Ask, null>) => void) => (k: ApiKey) => (
  <KeyActionsCell manage={manage} onAsk={onAsk} row={k} />
);

function Keys({
  view,
  session,
  onShow,
}: {
  view: ApiKeysView;
  session: OversightSession;
  onShow: (secret: string) => void;
}) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const revoke = useRevokeApiKey();
  const rotate = useRotateApiKey();
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const revokeKey = useIntentKey();
  const rotateKey = useIntentKey();
  const fail = useWriteFail("oversight.apikeys.refused.");
  const stack = useSettingsStack();
  const [ask, setAsk] = useState<Ask>(null);
  const now = session.now;
  const state = createState(view);
  const pending = revoke.isPending || rotate.isPending;

  const columns: SummaryColumn<ApiKey>[] = [
    { id: "name", header: t("oversight.apikeys.col.name"), cell: keyNameOf },
    { id: "scopes", header: t("oversight.apikeys.col.scopes"), cell: keyScopesOf },
    { id: "state", header: t("oversight.apikeys.col.state"), cell: keyStateOf },
    { id: "lastUsed", header: t("oversight.apikeys.col.lastUsed"), cell: keyLastUsedOf(now) },
    { id: "ends", header: t("oversight.apikeys.col.ends"), cell: keyEndsOf(now) },
    {
      id: "made",
      header: t("oversight.apikeys.col.made"),
      cell: (k) =>
        t("oversight.apikeys.madeBy", {
          date: date(k.createdAt),
          by: k.createdBy ? text(k.createdBy.name) : t("oversight.apikeys.bySystem"),
        }),
    },
    ...(view.can.manage
      ? [
          {
            id: "actions",
            header: t("oversight.access.col.actions"),
            align: "end" as const,
            cell: keyActionsOf(view.can.manage, setAsk),
          },
        ]
      : []),
  ];

  const confirm = () => {
    if (!ask) return;
    if (ask.kind === "revoke")
      revoke.mutate(
        { id: ask.key.id },
        {
          intentKey: revokeKey,
          onSuccess: () => {
            notify.success(t("oversight.apikeys.revoke.done", { name: ask.key.name }));
            setAsk(null);
          },
          onError: (error) => {
            setAsk(null);
            fail(error);
          },
        },
      );
    else
      rotate.mutate(
        { id: ask.key.id },
        {
          intentKey: rotateKey,
          onSuccess: (made) => {
            // The new key's secret goes to the dialog; the call's own state is dropped at once.
            onShow(made.secret);
            rotate.reset();
            setAsk(null);
          },
          onError: (error) => {
            setAsk(null);
            fail(error);
          },
        },
      );
  };

  return (
    <>
      <p className="text-sm text-muted">
        {t("oversight.apikeys.limits", {
          active: n(activeCount(view.keys)),
          max: n(view.limits.maxActive),
          days: n(view.limits.maxLifetimeDays),
        })}
      </p>
      {state === "limit" ? (
        <Notice
          kind="warning"
          title={t("oversight.apikeys.limit.title", { max: n(view.limits.maxActive) })}
        >
          {t("oversight.apikeys.limit.why")}
        </Notice>
      ) : null}
      {view.keys.length === 0 ? (
        <EmptyState
          action={
            state === "ok" ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() =>
                  stack.show(<CreateApiKeySheet now={now} view={view} onCreated={onShow} />)
                }
              >
                <Plus aria-hidden className="size-4" />
                {t("oversight.apikeys.create.title")}
              </Button>
            ) : undefined
          }
          title={t("oversight.apikeys.empty.title")}
          why={t("oversight.apikeys.empty.why")}
        />
      ) : (
        <SummaryTable
          caption={t("oversight.settings.nav.apiKeys")}
          columns={columns}
          getRowId={(k) => k.id}
          minWidth={820}
          rows={view.keys}
        />
      )}
      <p className="text-xs text-muted">{t("oversight.apikeys.foot")}</p>
      <OverlayConfirm
        body={
          ask
            ? ask.kind === "revoke"
              ? t("oversight.apikeys.revoke.why", { name: ask.key.name })
              : t("oversight.apikeys.rotate.why", {
                  name: ask.key.name,
                  days: view.limits.overlapDays,
                })
            : undefined
        }
        confirmLabel={t(
          ask?.kind === "rotate"
            ? "oversight.apikeys.rotate.confirm"
            : "oversight.apikeys.revoke.confirm",
        )}
        isOpen={ask !== null}
        isPending={pending}
        title={
          ask?.kind === "rotate"
            ? t("oversight.apikeys.rotate.ask", { name: ask.key.name })
            : t("oversight.apikeys.revoke.ask", { name: ask?.key.name ?? "" })
        }
        tone={ask?.kind === "rotate" ? "default" : "danger"}
        onCancel={() => setAsk(null)}
        onConfirm={confirm}
      />
    </>
  );
}

export function ApiKeysSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const stack = useSettingsStack();
  const keys = useApiKeys();
  // The secret lives here, above the list and the form, so neither a refetch nor the form closing drops it.
  const secret = useOneTimeSecret();
  const view = keys.data;
  const state = view ? createState(view) : "readonly";
  return (
    <SettingsPage
      wide
      actions={
        view && state !== "readonly" ? (
          <Button
            isDisabled={state === "limit"}
            size="sm"
            variant="primary"
            onPress={() =>
              stack.show(
                <CreateApiKeySheet now={session.now} view={view} onCreated={secret.show} />,
              )
            }
          >
            <Plus aria-hidden className="size-4" />
            {t("oversight.apikeys.create.title")}
          </Button>
        ) : null
      }
      description={t("oversight.apikeys.description", { authority: text(session.authority.name) })}
      title={t("oversight.settings.nav.apiKeys")}
    >
      <Notice title={t("oversight.apikeys.secret.title")}>
        {t("oversight.apikeys.secret.body")}
      </Notice>
      <QueryState query={keys} rows={6}>
        {(v) => <Keys session={session} view={v} onShow={secret.show} />}
      </QueryState>
      <OneTimeSecretDialog
        body={t("oversight.apikeys.secret.dialog")}
        dispatch={secret.dispatch}
        state={secret.state}
        title={t("oversight.apikeys.secret.dialogTitle")}
        what={t("oversight.apikeys.secret.short")}
      />
    </SettingsPage>
  );
}
