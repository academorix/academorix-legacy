import type {
  DirectoryGroup,
  OversightSession,
  SignInPolicy,
  SignInSettings,
  SignInStep,
  SignInTest,
} from "@academorix/oversight-api";
import {
  useRunSignInTest,
  useSaveSignInPolicy,
  useSignInSettings,
} from "@academorix/oversight-api/react";
import { Copy, Key } from "@gravity-ui/icons";
import { Button, Chip, Label, Switch } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { Stepper } from "@heroui-pro/react/stepper";
import { useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { QueryState } from "@/components/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice";
import { ActionLink } from "@/components/pressable";
import { useAdminText } from "@/components/settings/audit-text";
import {
  Block,
  Field,
  Ltr,
  SettingsPage,
  StateChip,
  useFail,
  useRoleName,
} from "@/components/settings/parts";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { settingsHref } from "@/lib/settings-window";

/*
 * Settings: sign-in and directory (design canvas, board CcSsoSetup). A guided set-up with the
 * fixture standing in for the authority's directory: what the authority's IT team needs from
 * Oversight, how their attributes map, a test sign-in that signs no one in, the sign-in policy
 * (waits for Save: it changes things for other people), the groups the roles come from, joiners
 * and leavers, break-glass accounts and the changes of these settings. No secret is ever shown.
 */

const STEPS: readonly SignInStep[] = ["connection", "service", "attributes", "test", "policy"];

/** A value to read out and copy: an address or an identifier, never mirrored. */
function CopyRow({ label, value, what }: { label: string; value: string; what: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-3">
      <Field label={label}>
        <Ltr>{value}</Ltr>
      </Field>
      <IconButton
        label={t("oversight.settings.signIn.copy", { what })}
        onPress={() => {
          const done = () => notify.success(t("oversight.settings.signIn.copied", { what }));
          try {
            void navigator.clipboard.writeText(value).then(done, () => undefined);
          } catch {
            /* the clipboard is blocked: nothing was copied and nothing is claimed */
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
      </IconButton>
    </div>
  );
}

function useReachText() {
  const { t } = useI18n();
  const names = useNames();
  return (reach: DirectoryGroup["reach"] | SignInTest["gets"]["reach"]) => {
    if (reach === "all") return t("oversight.settings.signIn.reach.all");
    if ("officeId" in reach)
      return t("oversight.settings.signIn.reach.office", { name: names.office(reach.officeId) });
    if (reach.kind === "all") return t("oversight.settings.signIn.reach.all");
    return t("oversight.settings.signIn.reach.area", { name: names.area(reach.areaId) });
  };
}

function TestResult({ test }: { test: SignInTest }) {
  const { t, text } = useI18n();
  const { time, day } = useFmt();
  const roleName = useRoleName();
  const reachText = useReachText();
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <StateChip
          label={t(
            test.passed
              ? "oversight.settings.signIn.test.passed"
              : "oversight.settings.signIn.test.failed",
          )}
          tone={test.passed ? "done" : "problem"}
        />
        <span className="text-muted">
          {t("oversight.settings.signIn.test.when", {
            day: day(test.at),
            time: time(test.at),
            by: text(test.by.name),
          })}
        </span>
      </p>
      <ul className="space-y-1 text-sm">
        {test.checks.map((c) => (
          <li key={c.check}>
            <StateChip
              label={t(`oversight.settings.signIn.check.${c.check}`)}
              tone={c.passed ? "done" : "problem"}
            />
          </li>
        ))}
      </ul>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs text-muted">{t("oversight.settings.signIn.test.sent")}</dt>
          <dd className="mt-1 space-y-1 text-sm">
            {test.received.map((r) => (
              <p key={r.field} className="flex flex-wrap gap-x-2">
                <span className="text-muted">
                  {t(`oversight.settings.signIn.field.${r.field}`)}
                </span>
                <Ltr mono={false}>{r.values.join(", ")}</Ltr>
              </p>
            ))}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">{t("oversight.settings.signIn.test.gets")}</dt>
          <dd className="mt-1 flex flex-wrap gap-1 text-sm">
            {test.gets.roles.map((r) => (
              <Chip key={r} size="sm" variant="soft">
                <Chip.Label>{roleName(r)}</Chip.Label>
              </Chip>
            ))}
            <Chip size="sm" variant="soft">
              <Chip.Label>{reachText(test.gets.reach)}</Chip.Label>
            </Chip>
          </dd>
        </div>
      </dl>
    </div>
  );
}

function PolicyBlock({ view }: { view: SignInSettings }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const save = useSaveSignInPolicy();
  const fail = useFail("oversight.settings.error.");
  const [draft, setDraft] = useState<SignInPolicy | null>(null);
  const policy = draft ?? view.policy;
  const changes =
    (policy.sso.required !== view.policy.sso.required ? 1 : 0) +
    (policy.session.absoluteHours !== view.policy.session.absoluteHours ? 1 : 0) +
    (policy.stepUp.forRecords !== view.policy.stepUp.forRecords ? 1 : 0);
  const can = view.can.manage;
  const set = (patch: Partial<SignInPolicy>) => setDraft({ ...policy, ...patch });
  const setHours = (absoluteHours: number) =>
    set({ session: { ...policy.session, absoluteHours } });

  return (
    <Block title={t("oversight.settings.signIn.policy.title")}>
      <div className="space-y-4">
        <Switch
          className="w-full"
          isDisabled={!can}
          isSelected={policy.sso.required}
          onChange={(on: boolean) => set({ sso: { ...policy.sso, required: on } })}
        >
          <Switch.Content className="flex w-full items-center justify-between gap-4">
            <span className="min-w-0">
              <Label className="block text-sm font-medium">
                {t("oversight.settings.signIn.policy.sso", { domains: view.domains.join(", ") })}
              </Label>
              <span className="block text-xs text-muted">
                {t("oversight.settings.signIn.policy.ssoHint")}
              </span>
            </span>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-medium">
              {t("oversight.settings.signIn.policy.session")}
            </span>
            <span className="block text-xs text-muted">
              {t("oversight.settings.signIn.policy.sessionHint")}
            </span>
          </span>
          <Segment
            aria-label={t("oversight.settings.signIn.policy.session")}
            isDisabled={!can}
            selectedKey={String(policy.session.absoluteHours)}
            size="sm"
            onSelectionChange={(key) => setHours(Number(key))}
          >
            {([4, 8, 12] as const).map((h) => (
              <Segment.Item key={h} id={String(h)}>
                {t("oversight.settings.signIn.policy.hours", { hours: n(h) })}
              </Segment.Item>
            ))}
          </Segment>
        </div>

        <Switch
          className="w-full"
          isDisabled={!can}
          isSelected={policy.stepUp.forRecords}
          onChange={(on: boolean) => set({ stepUp: { ...policy.stepUp, forRecords: on } })}
        >
          <Switch.Content className="flex w-full items-center justify-between gap-4">
            <span className="min-w-0">
              <Label className="block text-sm font-medium">
                {t("oversight.settings.signIn.policy.reauth")}
              </Label>
              <span className="block text-xs text-muted">
                {t("oversight.settings.signIn.policy.reauthHint")}
              </span>
            </span>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>

        <p className="text-sm">
          <span className="font-medium">{t("oversight.settings.signIn.policy.factor")}</span>{" "}
          <span className="text-muted">{t("oversight.settings.signIn.policy.factorHint")}</span>
        </p>
        <p className="text-sm text-muted">
          {t("oversight.settings.signIn.policy.outside", {
            count: view.outside.people,
            days: n(view.outside.maxDays),
          })}{" "}
          <ActionLink href={settingsHref("officials")}>
            {t("oversight.settings.nav.officials")}
          </ActionLink>
        </p>
      </div>
      {changes > 0 ? (
        <div className="space-y-3">
          <Notice
            role="status"
            title={t("oversight.settings.signIn.policy.unsaved", { count: changes })}
          />
          <span className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="tertiary" onPress={() => setDraft(null)}>
              {t("oversight.settings.signIn.policy.discard")}
            </Button>
            <Button
              isPending={save.isPending}
              size="sm"
              variant="primary"
              onPress={() =>
                save.mutate(policy, {
                  onSuccess: () => {
                    notify.success(t("oversight.settings.signIn.policy.saved"));
                    setDraft(null);
                  },
                  onError: fail,
                })
              }
            >
              {t("oversight.settings.signIn.policy.save")}
            </Button>
          </span>
        </div>
      ) : null}
    </Block>
  );
}

export function SignInSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date, day, time } = useFmt();
  const roleName = useRoleName();
  const reachText = useReachText();
  const words = useAdminText("oversight.settings.text.");
  const settings = useSignInSettings();
  const run = useRunSignInTest();
  const fail = useFail("oversight.settings.error.");
  const authority = session.authority.shortName;

  return (
    <QueryState query={settings} rows={12}>
      {(view) => {
        const current =
          view.steps.find((s) => s.state === "current")?.step ??
          view.steps.find((s) => s.state === "to_finish")?.step ??
          null;
        const attributes: SummaryColumn<SignInSettings["attributes"][number]>[] = [
          {
            id: "field",
            header: t("oversight.settings.signIn.attr.field"),
            cell: (a) => (
              <span>
                {t(`oversight.settings.signIn.field.${a.field}`)}
                {a.optional ? (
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
            cell: (a) => <Ltr>{a.attribute}</Ltr>,
          },
          {
            id: "last",
            header: t("oversight.settings.signIn.attr.last"),
            cell: (a) => <Ltr mono={false}>{a.lastTest}</Ltr>,
          },
        ];
        const groups: SummaryColumn<DirectoryGroup>[] = [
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
            cell: (g) => reachText(g.reach),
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
        const cert = view.certificate;
        const certSoon = cert.daysLeft <= 60 && !cert.nextInMetadata;
        const prov = view.provisioning;
        return (
          <SettingsPage
            description={t("oversight.settings.signIn.description", {
              authority: text(session.authority.name),
            })}
            title={t("oversight.settings.nav.signIn")}
          >
            <Stepper
              aria-label={t("oversight.settings.signIn.steps")}
              currentStep={Math.max(0, STEPS.indexOf(current ?? "policy"))}
              size="sm"
            >
              {STEPS.map((s) => {
                const state = view.steps.find((x) => x.step === s)?.state ?? "upcoming";
                return (
                  <Stepper.Step key={s}>
                    <Stepper.Indicator />
                    <Stepper.Content>
                      <Stepper.Title className="text-xs sm:text-sm">
                        {t(`oversight.settings.signIn.step.${s}`)}
                      </Stepper.Title>
                      <span className="block text-xs text-muted">
                        {t(`oversight.settings.signIn.state.${state}`)}
                      </span>
                    </Stepper.Content>
                    <Stepper.Separator />
                  </Stepper.Step>
                );
              })}
            </Stepper>

            {certSoon ? (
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
                    onPress={() => {
                      try {
                        void navigator.clipboard
                          .writeText(
                            t("oversight.settings.signIn.cert.note", {
                              authority,
                              date: date(cert.validTo),
                            }),
                          )
                          .then(
                            () => notify.success(t("oversight.settings.signIn.cert.noteCopied")),
                            () => undefined,
                          );
                      } catch {
                        /* blocked clipboard */
                      }
                    }}
                  >
                    <Copy aria-hidden className="size-4" />
                    {t("oversight.settings.signIn.cert.copyNote")}
                  </Button>
                </span>
              </Notice>
            ) : null}

            <Block
              aside={
                <StateChip
                  label={t("oversight.settings.signIn.connection.since", {
                    date: date(view.connection.connectedOn),
                  })}
                  tone="done"
                />
              }
              title={t("oversight.settings.signIn.connection.title")}
            >
              <dl className="grid gap-3 sm:grid-cols-2">
                <Field label={t("oversight.settings.signIn.connection.provider")}>
                  {text(view.connection.provider)}
                </Field>
                <Field label={t("oversight.settings.signIn.connection.protocol")}>
                  {t(`oversight.settings.signIn.protocol.${view.connection.protocol}`)}
                </Field>
                <Field label={t("oversight.settings.signIn.connection.metadata")}>
                  <Ltr>{view.connection.metadataUrl}</Ltr>
                </Field>
                <Field label={t("oversight.settings.signIn.connection.read")}>
                  {t("oversight.settings.signIn.connection.readAt", {
                    time: time(view.connection.metadataReadAt),
                    hours: n(view.connection.refreshHours),
                  })}
                </Field>
                <Field label={t("oversight.settings.signIn.connection.entity")}>
                  <Ltr>{view.connection.entityId}</Ltr>
                </Field>
                <Field label={t("oversight.settings.signIn.connection.address")}>
                  <Ltr>{view.connection.signInUrl}</Ltr>
                </Field>
              </dl>
              <p className="text-xs text-muted">
                {t("oversight.settings.signIn.connection.secure")}
              </p>
            </Block>

            <Block title={t("oversight.settings.signIn.service.title")}>
              <p className="text-sm text-muted">{t("oversight.settings.signIn.service.body")}</p>
              <div className="space-y-2">
                <CopyRow
                  label={t("oversight.settings.signIn.service.entity")}
                  value={view.service.entityId}
                  what={t("oversight.settings.signIn.service.entityShort")}
                />
                <CopyRow
                  label={t("oversight.settings.signIn.service.reply")}
                  value={view.service.replyUrl}
                  what={t("oversight.settings.signIn.service.replyShort")}
                />
                <CopyRow
                  label={t("oversight.settings.signIn.service.signOut")}
                  value={view.service.signOutUrl}
                  what={t("oversight.settings.signIn.service.signOutShort")}
                />
              </div>
              <dl className="grid gap-3 border-t border-separator pt-3 sm:grid-cols-2">
                <Field label={t("oversight.settings.signIn.cert.title")}>
                  <Ltr>{cert.subject}</Ltr> {t("oversight.settings.signIn.cert.fingerprint")}{" "}
                  <Ltr>{cert.fingerprintEnding}</Ltr>
                </Field>
                <Field label={t("oversight.settings.signIn.cert.ends")}>
                  {t("oversight.settings.signIn.cert.in", { days: n(cert.daysLeft) })}
                  <span className="block text-xs text-muted">
                    {t("oversight.settings.signIn.cert.valid", {
                      from: date(cert.validFrom),
                      to: date(cert.validTo),
                    })}{" "}
                    {cert.nextInMetadata
                      ? t("oversight.settings.signIn.cert.nextIn")
                      : t("oversight.settings.signIn.cert.nextNot")}
                  </span>
                </Field>
              </dl>
            </Block>

            <Block title={t("oversight.settings.signIn.attr.title")}>
              <SummaryTable
                caption={t("oversight.settings.signIn.attr.title")}
                columns={attributes}
                getRowId={(a) => a.field}
                minWidth={520}
                rows={view.attributes}
              />
              <p className="text-xs text-muted">{t("oversight.settings.signIn.attr.never")}</p>
            </Block>

            <Block
              aside={
                view.can.manage ? (
                  <Button
                    isPending={run.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      run.mutate(
                        {},
                        {
                          onSuccess: ({ startUrl }) => {
                            // A provider's start address is on another origin: open it, and the result
                            // comes back to the settings. The demo has no provider: its address is this
                            // origin's and its result is already here.
                            if (
                              new URL(startUrl, window.location.href).origin !==
                              window.location.origin
                            )
                              window.open(startUrl, "_blank", "noopener,noreferrer");
                            notify.success(t("oversight.settings.signIn.test.done"));
                          },
                          onError: fail,
                        },
                      )
                    }
                  >
                    <Key aria-hidden className="size-4" />
                    {t("oversight.settings.signIn.test.run")}
                  </Button>
                ) : null
              }
              title={t("oversight.settings.signIn.test.title")}
            >
              {view.test ? (
                <TestResult test={view.test} />
              ) : (
                <p className="text-sm text-muted">{t("oversight.settings.signIn.test.none")}</p>
              )}
              <p className="text-xs text-muted">{t("oversight.settings.signIn.test.note")}</p>
            </Block>

            <PolicyBlock view={view} />

            <Block
              aside={<span className="text-sm text-muted">{n(view.groups.length)}</span>}
              title={t("oversight.settings.signIn.groups.title")}
            >
              <SummaryTable
                caption={t("oversight.settings.signIn.groups.title")}
                columns={groups}
                getRowId={(g) => g.group}
                minWidth={620}
                rows={view.groups}
              />
              <ul className="space-y-1 text-xs text-muted">
                <li>{t("oversight.settings.signIn.groups.add")}</li>
                <li>{t("oversight.settings.signIn.groups.none")}</li>
                <li>{t("oversight.settings.signIn.groups.twoNote")}</li>
              </ul>
            </Block>

            <Block
              aside={
                <StateChip
                  label={t(
                    prov.on
                      ? "oversight.settings.signIn.scim.on"
                      : "oversight.settings.signIn.scim.off",
                  )}
                  tone={prov.on ? "done" : "off"}
                />
              }
              title={t("oversight.settings.signIn.scim.title")}
            >
              <dl className="grid gap-3 sm:grid-cols-3">
                <Field label={t("oversight.settings.signIn.scim.last")}>
                  {time(prov.lastSyncAt)}
                  <span className="block text-xs text-muted">
                    {t("oversight.settings.signIn.scim.every", { minutes: n(prov.everyMinutes) })}
                  </span>
                </Field>
                <Field label={t("oversight.settings.signIn.scim.joiners")}>
                  {n(prov.joinersThisWeek)}
                  <span className="block text-xs text-muted">
                    {t("oversight.settings.signIn.scim.joinersNote")}
                  </span>
                </Field>
                <Field label={t("oversight.settings.signIn.scim.leavers")}>
                  {n(prov.leaversThisWeek)}
                  <span className="block text-xs text-muted">
                    {t("oversight.settings.signIn.scim.leaversNote")}
                  </span>
                </Field>
              </dl>
              <CopyRow
                label={t("oversight.settings.signIn.scim.address")}
                value={prov.address}
                what={t("oversight.settings.signIn.scim.addressShort")}
              />
              <p className="text-sm">
                <span className="text-xs text-muted">
                  {t("oversight.settings.signIn.scim.token")}
                </span>{" "}
                {t("oversight.settings.signIn.scim.tokenValue", {
                  ending: `••••${prov.token.ending}`,
                  date: date(prov.token.madeOn),
                  by: text(prov.token.by.name),
                  ends: date(prov.token.endsOn),
                })}
              </p>
              <ul className="space-y-1.5 text-sm">
                {prov.events.map((e) => (
                  <li key={e.at} className="flex flex-wrap gap-x-3">
                    <span className="text-muted tabular-nums">
                      {day(e.at)} {time(e.at)}
                    </span>
                    <span className="font-medium">
                      {t(`oversight.settings.signIn.event.${e.kind}`)}
                    </span>
                    <span>{words(e.detail)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">{t("oversight.settings.signIn.scim.foot")}</p>
            </Block>

            <Block
              aside={
                <span className="text-sm text-muted">
                  {t("oversight.settings.signIn.glass.count", { count: view.breakGlass.length })}
                </span>
              }
              title={t("oversight.settings.signIn.glass.title")}
            >
              <p className="text-sm text-muted">{t("oversight.settings.signIn.glass.body")}</p>
              <ul className="space-y-3">
                {view.breakGlass.map((b) => (
                  <li key={b.id} className="space-y-0.5 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <StateChip
                        label={t(
                          b.ready
                            ? "oversight.settings.signIn.glass.ready"
                            : "oversight.settings.signIn.glass.notReady",
                        )}
                        tone={b.ready ? "done" : "problem"}
                      />
                      <Ltr>{b.address}</Ltr>
                    </p>
                    <p className="text-xs text-muted">
                      {b.lastUsedAt
                        ? t("oversight.settings.signIn.glass.used", {
                            keeper: text(b.keeper.name),
                            date: date(b.lastUsedAt),
                            time: time(b.lastUsedAt),
                          })
                        : t("oversight.settings.signIn.glass.never", {
                            keeper: text(b.keeper.name),
                          })}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">{t("oversight.settings.signIn.glass.limits")}</p>
            </Block>

            <Block
              aside={
                session.can.viewAudit ? (
                  <ActionLink href={settingsHref("audit")}>
                    {t("oversight.settings.nav.audit")}
                  </ActionLink>
                ) : null
              }
              title={t("oversight.settings.signIn.changes.title")}
            >
              <ul className="space-y-1.5 text-sm">
                {view.changes.map((c) => (
                  <li key={`${c.at}-${c.what.key}`} className="flex flex-wrap gap-x-3">
                    <span className="text-muted tabular-nums">
                      {day(c.at)} {time(c.at)}
                    </span>
                    <span className="font-medium">
                      {c.by ? text(c.by.name) : t("oversight.settings.signIn.changes.sync")}
                    </span>
                    <span>{words(c.what)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">{t("oversight.settings.signIn.changes.foot")}</p>
            </Block>
          </SettingsPage>
        );
      }}
    </QueryState>
  );
}
