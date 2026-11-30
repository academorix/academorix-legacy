import type { DirectoryConnection, DirectoryDomain } from "@academorix/oversight-api";
import { useChangeDirectoryDomain, useIntentKey } from "@academorix/oversight-api/react";
import { Ellipsis, Plus } from "@gravity-ui/icons";
import { Button, Description, Dropdown, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { FieldLabel } from "@/components/field-label/field-label";
import { IconButton } from "@/components/kit-console/icon-button";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlayConfirm } from "@/components/overlay/overlay";
import { CopyRow } from "@/components/settings/copy-row";
import { Block, Ltr, StateChip, SubSheet, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  domainActions,
  hasDomain,
  isDomain,
  normaliseDomain,
} from "@/functions/directory-form.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings, sign-in: the domains the connection covers. An address at a verified domain signs in through
 * the provider, so adding or removing one changes who must use single sign-on: each change is asked
 * for in words first (what changes, for whom, and that nobody is signed out), then recorded in the audit
 * and security logs. A new domain is "pending" until its DNS record is found.
 */

const ERROR_PREFIX = "oversight.sso.refused.";

function AddDomainSheet({ connection }: { connection: DirectoryConnection }) {
  const { t } = useI18n();
  const { hide } = useSettingsStack();
  const change = useChangeDirectoryDomain();
  const fail = useWriteFail(ERROR_PREFIX);
  const intent = useIntentKey();
  const [typed, setTyped] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<"required" | "invalid" | "listed" | "taken" | null>(null);
  const domain = normaliseDomain(typed);

  const ask = () => {
    if (domain === "") setProblem("required");
    else if (!isDomain(domain)) setProblem("invalid");
    else if (hasDomain(connection.domains, domain)) setProblem("listed");
    else {
      setProblem(null);
      setConfirming(true);
    }
  };

  const add = () =>
    change.mutate(
      { action: "add", domain },
      {
        intentKey: intent,
        onSuccess: () => {
          setConfirming(false);
          notify.success(t("oversight.sso.domains.added", { domain }));
          hide();
        },
        onError: (error) => {
          setConfirming(false);
          const failure = fail(error, ["refused"]);
          if (failure?.kind === "refused" && failure.reason === "domain_taken") setProblem("taken");
          else if (failure?.kind === "refused") fail(error);
        },
      },
    );

  return (
    <SubSheet
      dirty={typed !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isDisabled={typed.trim() === ""} size="sm" variant="primary" onPress={ask}>
            {t("oversight.sso.domains.add")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.signIn")}
      title={t("oversight.sso.domains.addTitle")}
    >
      <TextField
        isRequired
        className="w-full"
        isInvalid={problem !== null}
        value={typed}
        onChange={(v) => {
          setTyped(v);
          setProblem(null);
        }}
      >
        <FieldLabel>{t("oversight.sso.domains.domain")}</FieldLabel>
        <Input
          className="text-base sm:text-sm"
          dir="ltr"
          placeholder={t("oversight.sso.domains.placeholder")}
        />
        <Description>{t("oversight.sso.domains.hint")}</Description>
        <FieldError>{problem ? t(`oversight.sso.domains.error.${problem}`) : null}</FieldError>
      </TextField>
      <Notice title={t("oversight.sso.domains.dns")} />
      <OverlayConfirm
        body={t("oversight.sso.domains.addWhy", { domain, provider: connection.label })}
        confirmLabel={t("oversight.sso.domains.addConfirm")}
        isOpen={confirming}
        isPending={change.isPending}
        title={t("oversight.sso.domains.addAsk", { domain })}
        onCancel={() => setConfirming(false)}
        onConfirm={add}
      />
    </SubSheet>
  );
}

function DomainCell({ domain: d }: { domain: DirectoryDomain }) {
  const { t } = useI18n();
  return (
    <span className="block min-w-0 space-y-2">
      <Ltr>{d.domain}</Ltr>
      {d.record ? (
        <span className="block space-y-1.5">
          <span className="block text-xs text-muted">{t("oversight.sso.domains.record")}</span>
          <CopyRow
            label={t("oversight.sso.domains.recordName", { type: d.record.type })}
            value={d.record.name}
            what={t("oversight.sso.domains.recordNameShort")}
          />
          <CopyRow
            label={t("oversight.sso.domains.recordValue")}
            value={d.record.value}
            what={t("oversight.sso.domains.recordValueShort")}
          />
        </span>
      ) : null}
    </span>
  );
}
const domainOf = (d: DirectoryDomain) => <DomainCell domain={d} />;

function DomainStatus({ domain: d }: { domain: DirectoryDomain }) {
  const { t } = useI18n();
  return (
    <StateChip
      label={t(`oversight.sso.domains.status.${d.status}`)}
      tone={d.status === "verified" ? "done" : "waiting"}
    />
  );
}
const domainStatusOf = (d: DirectoryDomain) => <DomainStatus domain={d} />;

function DomainSince({ domain: d }: { domain: DirectoryDomain }) {
  const { t } = useI18n();
  const { date } = useFmt();
  return d.verifiedAt ? (
    date(d.verifiedAt)
  ) : (
    <span className="text-muted">{t("oversight.sso.domains.notYet")}</span>
  );
}
const domainSinceOf = (d: DirectoryDomain) => <DomainSince domain={d} />;

function DomainActions({
  domain: d,
  checking,
  onVerify,
  onRemove,
}: {
  domain: DirectoryDomain;
  checking: boolean;
  onVerify: (d: DirectoryDomain) => void;
  onRemove: (d: DirectoryDomain) => void;
}) {
  const { t } = useI18n();
  return (
    <MenuButton
      label={t("oversight.sso.domains.more", { domain: d.domain })}
      renderTrigger={(open) => (
        <IconButton
          isPending={checking}
          label={t("oversight.sso.domains.more", { domain: d.domain })}
          onPress={open}
        >
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => {
        if (key === "verify") onVerify(d);
        if (key === "remove") onRemove(d);
      }}
    >
      {domainActions(d).map((a) => (
        <Dropdown.Item
          key={a}
          id={a}
          textValue={t(`oversight.sso.domains.action.${a}`)}
          variant={a === "remove" ? "danger" : undefined}
        >
          <Label>{t(`oversight.sso.domains.action.${a}`)}</Label>
        </Dropdown.Item>
      ))}
    </MenuButton>
  );
}

/** The domains table: the name with its DNS record, the state, since when, and (for those who manage it) the menu. */
function useDomainColumns(
  c: DirectoryConnection,
  checking: string | null,
  onVerify: (d: DirectoryDomain) => void,
  onRemove: (d: DirectoryDomain) => void,
) {
  const { t } = useI18n();
  const columns: SummaryColumn<DirectoryDomain>[] = [
    { id: "domain", header: t("oversight.sso.domains.domain"), cell: domainOf },
    { id: "status", header: t("oversight.sso.domains.statusColumn"), cell: domainStatusOf },
    { id: "since", header: t("oversight.sso.domains.since"), cell: domainSinceOf },
    ...(c.can.manage
      ? [
          {
            id: "actions",
            header: t("oversight.access.col.actions"),
            align: "end" as const,
            cell: (d: DirectoryDomain) => (
              <DomainActions
                checking={checking === d.domain}
                domain={d}
                onRemove={onRemove}
                onVerify={onVerify}
              />
            ),
          },
        ]
      : []),
  ];
  return columns;
}

export function DomainsBlock({ connection: c }: { connection: DirectoryConnection }) {
  const { t } = useI18n();
  const stack = useSettingsStack();
  const change = useChangeDirectoryDomain();
  const fail = useWriteFail(ERROR_PREFIX);
  const [removing, setRemoving] = useState<DirectoryDomain | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const lastVerified = (d: DirectoryDomain) =>
    d.status === "verified" && c.domains.filter((x) => x.status === "verified").length === 1;

  const verify = (d: DirectoryDomain) => {
    setChecking(d.domain);
    change.mutate(
      { action: "verify", domain: d.domain },
      {
        onSuccess: (answer) => {
          const now = answer.domains.find((x) => x.domain === d.domain);
          if (now?.status === "verified")
            notify.success(t("oversight.sso.domains.verified", { domain: d.domain }));
          else notify.info(t("oversight.sso.domains.notFound", { domain: d.domain }));
        },
        onError: (error) => fail(error),
        onSettled: () => setChecking(null),
      },
    );
  };

  const columns = useDomainColumns(c, checking, verify, setRemoving);

  return (
    <Block
      aside={
        c.can.manage ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => stack.show(<AddDomainSheet connection={c} />)}
          >
            <Plus aria-hidden className="size-4" />
            {t("oversight.sso.domains.addTitle")}
          </Button>
        ) : null
      }
      title={t("oversight.sso.domains.title")}
    >
      <p className="text-sm text-muted">{t("oversight.sso.domains.body")}</p>
      {c.domains.length === 0 ? (
        <Notice kind="warning" title={t("oversight.sso.domains.none")}>
          {t("oversight.sso.domains.noneWhy")}
        </Notice>
      ) : (
        <SummaryTable
          caption={t("oversight.sso.domains.title")}
          columns={columns}
          getRowId={(d) => d.domain}
          minWidth={520}
          rows={c.domains}
        />
      )}
      <OverlayConfirm
        body={
          removing
            ? lastVerified(removing)
              ? t("oversight.sso.domains.removeLast", { domain: removing.domain })
              : t("oversight.sso.domains.removeWhy", { domain: removing.domain })
            : undefined
        }
        confirmLabel={t("oversight.sso.domains.removeConfirm")}
        isOpen={removing !== null}
        isPending={change.isPending}
        title={t("oversight.sso.domains.removeAsk", { domain: removing?.domain ?? "" })}
        tone="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          change.mutate(
            { action: "remove", domain: removing.domain },
            {
              onSuccess: () => {
                notify.success(t("oversight.sso.domains.removed", { domain: removing.domain }));
                setRemoving(null);
              },
              onError: (error) => {
                setRemoving(null);
                fail(error);
              },
            },
          );
        }}
      />
    </Block>
  );
}
