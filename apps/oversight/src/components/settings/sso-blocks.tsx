import type {
  AuthorityReach,
  DirectoryConnection,
  DirectoryGroupRow,
  OversightSession,
} from "@academorix/oversight-api";
import { Copy, Pencil } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import { Notice } from "@/components/notice";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { CopyRow, useCopy } from "@/components/settings/copy-row";
import { EditConnectionSheet } from "@/components/settings/sso-form";
import {
  Block,
  Field,
  Ltr,
  StateChip,
  useRoleName,
  useSettingsStack,
} from "@/components/settings/parts";
import { reachOfGrant } from "@/lib/directory-form";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";

/*
 * Settings, sign-in: the blocks that read the saved connection (what it is, what IT needs from Oversight,
 * the attribute map and the groups). Nothing here shows a secret: a certificate is its fingerprint ending and
 * end date, and a client secret is only "set". Changing any of it is the one form (`EditConnectionSheet`).
 */

/** A group's reach in words: the whole authority, one office, one area or "several". */
export function useGrantText() {
  const { t } = useI18n();
  const names = useNames();
  return (grant: AuthorityReach): string => {
    const reach = reachOfGrant(grant);
    if (reach.kind === "all") return t("oversight.settings.signIn.reach.all");
    if (reach.kind === "office")
      return t("oversight.settings.signIn.reach.office", { name: names.office(reach.officeId) });
    const g = reach.grant;
    if (g.officeIds.length === 0 && g.areaIds.length === 1 && !g.sports?.length)
      return t("oversight.settings.signIn.reach.area", { name: names.area(g.areaIds[0]!) });
    return t("oversight.sso.reach.several", {
      count: g.officeIds.length + g.areaIds.length + (g.sports?.length ?? 0),
    });
  };
}

export function ConnectionBlock({
  connection: c,
  session,
}: {
  connection: DirectoryConnection;
  session: OversightSession;
}) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const stack = useSettingsStack();
  const copy = useCopy();
  const authority = session.authority.shortName;
  const cert = c.saml?.certificate ?? null;
  // A certificate that ends within 60 days is a notice; the note for IT carries the date.
  const certSoon = cert !== null && cert.daysLeft <= 60;
  return (
    <>
      {cert && certSoon ? (
        <Notice
          kind="warning"
          title={t("oversight.settings.signIn.cert.soon", {
            authority,
            date: date(cert.validTo),
            days: n(cert.daysLeft),
          })}
        >
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>{t("oversight.settings.signIn.cert.soonBody")}</span>
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                copy(
                  t("oversight.settings.signIn.cert.note", {
                    authority,
                    date: date(cert.validTo),
                  }),
                  t("oversight.sso.cert.noteShort"),
                )
              }
            >
              <Copy aria-hidden className="size-4" />
              {t("oversight.settings.signIn.cert.copyNote")}
            </Button>
          </span>
        </Notice>
      ) : null}
      <Block
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <StateChip
              label={t(`oversight.sso.status.${c.status}`)}
              tone={c.status === "configured" ? "done" : "problem"}
            />
            {c.can.manage ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => stack.show(<EditConnectionSheet session={session} />)}
              >
                <Pencil aria-hidden className="size-4" />
                {t("oversight.sso.edit")}
              </Button>
            ) : null}
          </span>
        }
        title={t("oversight.settings.signIn.connection.title")}
      >
        <dl className="grid gap-3 sm:grid-cols-2">
          <Field label={t("oversight.settings.signIn.connection.provider")}>{c.label}</Field>
          <Field label={t("oversight.settings.signIn.connection.protocol")}>
            {t(`oversight.settings.signIn.protocol.${c.protocol}`)}
          </Field>
          {c.saml ? (
            <>
              <Field label={t("oversight.settings.signIn.connection.entity")}>
                <Ltr>{c.saml.entityId}</Ltr>
              </Field>
              <Field label={t("oversight.settings.signIn.connection.address")}>
                <Ltr>{c.saml.signInUrl}</Ltr>
              </Field>
              <Field label={t("oversight.sso.cert.theirs")}>
                <Ltr>{c.saml.certificate.subject}</Ltr>{" "}
                {t("oversight.settings.signIn.cert.fingerprint")}{" "}
                <Ltr>{c.saml.certificate.fingerprintEnding}</Ltr>
              </Field>
              <Field label={t("oversight.settings.signIn.cert.ends")}>
                {t("oversight.settings.signIn.cert.in", { days: c.saml.certificate.daysLeft })}
                <span className="block text-xs text-muted">{date(c.saml.certificate.validTo)}</span>
              </Field>
            </>
          ) : null}
          {c.oidc ? (
            <>
              <Field label={t("oversight.sso.oidc.issuer")}>
                <Ltr>{c.oidc.issuer}</Ltr>
              </Field>
              <Field label={t("oversight.sso.oidc.clientId")}>
                <Ltr>{c.oidc.clientId}</Ltr>
              </Field>
              <Field label={t("oversight.sso.oidc.clientSecret")}>
                {t(
                  c.oidc.clientSecretSet ? "oversight.sso.oidc.isSet" : "oversight.sso.oidc.notSet",
                )}
                <span className="block text-xs text-muted">
                  {t("oversight.sso.oidc.writeOnly")}
                </span>
              </Field>
            </>
          ) : null}
          <Field label={t("oversight.sso.jit.label")}>
            {t(c.jit ? "oversight.sso.jit.on" : "oversight.sso.jit.off")}
          </Field>
          <Field label={t("oversight.sso.lastTest")}>
            {c.lastTest ? (
              t(
                c.lastTest.passed
                  ? "oversight.settings.signIn.test.passed"
                  : "oversight.settings.signIn.test.failed",
              )
            ) : (
              <span className="text-muted">{t("oversight.sso.lastTest.none")}</span>
            )}
          </Field>
        </dl>
        <p className="text-xs text-muted">{t("oversight.settings.signIn.connection.secure")}</p>
      </Block>
    </>
  );
}

export function ServiceBlock({ connection: c }: { connection: DirectoryConnection }) {
  const { t } = useI18n();
  return (
    <Block title={t("oversight.settings.signIn.service.title")}>
      <p className="text-sm text-muted">{t("oversight.settings.signIn.service.body")}</p>
      <div className="space-y-2">
        <CopyRow
          label={t("oversight.settings.signIn.service.entity")}
          value={c.serviceProvider.entityId}
          what={t("oversight.settings.signIn.service.entityShort")}
        />
        <CopyRow
          label={t("oversight.settings.signIn.service.reply")}
          value={c.serviceProvider.acsUrl}
          what={t("oversight.settings.signIn.service.replyShort")}
        />
        <CopyRow
          label={t("oversight.sso.service.metadata")}
          value={c.serviceProvider.metadataUrl}
          what={t("oversight.sso.service.metadataShort")}
        />
      </div>
    </Block>
  );
}

export function AttributesBlock({ connection: c }: { connection: DirectoryConnection }) {
  const { t } = useI18n();
  const columns: SummaryColumn<DirectoryConnection["options"]["fields"][number]>[] = [
    {
      id: "field",
      header: t("oversight.settings.signIn.attr.field"),
      cell: (f) => (
        <span>
          {t(`oversight.settings.signIn.field.${f.field}`)}
          {f.optional ? (
            <span className="text-xs text-muted">
              {" "}
              · {t("oversight.settings.signIn.attr.optional")}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "attribute",
      header: t("oversight.settings.signIn.attr.from"),
      cell: (f) => <Ltr>{c.attributeMap[f.field]}</Ltr>,
    },
  ];
  return (
    <Block title={t("oversight.settings.signIn.attr.title")}>
      <SummaryTable
        caption={t("oversight.settings.signIn.attr.title")}
        columns={columns}
        getRowId={(f) => f.field}
        minWidth={360}
        rows={c.options.fields}
      />
      <p className="text-xs text-muted">{t("oversight.settings.signIn.attr.never")}</p>
    </Block>
  );
}

export function GroupsBlock({ connection: c }: { connection: DirectoryConnection }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const roleName = useRoleName();
  const grantText = useGrantText();
  const columns: SummaryColumn<DirectoryGroupRow>[] = [
    {
      id: "group",
      header: t("oversight.settings.signIn.groups.group"),
      cell: (g) => <Ltr>{g.group}</Ltr>,
    },
    {
      id: "role",
      header: t("oversight.settings.signIn.groups.role"),
      cell: (g) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {roleName(g.role)}
          {g.twoAdministrators ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("oversight.settings.signIn.groups.two")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "reach",
      header: t("oversight.settings.signIn.groups.reach"),
      cell: (g) => grantText(g.reach),
    },
    {
      id: "people",
      header: t("oversight.settings.signIn.groups.people"),
      align: "end",
      cell: (g) =>
        g.people === 0 ? (
          <span className="text-muted">{t("oversight.settings.signIn.groups.noone")}</span>
        ) : (
          n(g.people)
        ),
    },
  ];
  return (
    <Block
      aside={<span className="text-sm text-muted">{n(c.groupToRole.length)}</span>}
      title={t("oversight.settings.signIn.groups.title")}
    >
      {c.groupToRole.length === 0 ? (
        <p className="text-sm text-muted">{t("oversight.sso.groups.none")}</p>
      ) : (
        <SummaryTable
          caption={t("oversight.settings.signIn.groups.title")}
          columns={columns}
          getRowId={(g) => g.group}
          minWidth={620}
          rows={c.groupToRole}
        />
      )}
      <ul className="space-y-1 text-xs text-muted">
        <li>{t("oversight.settings.signIn.groups.add")}</li>
        <li>{t("oversight.settings.signIn.groups.none")}</li>
        <li>{t("oversight.settings.signIn.groups.twoNote")}</li>
        <li>{t("oversight.access.directoryRule")}</li>
      </ul>
    </Block>
  );
}
