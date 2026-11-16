import type {
  AccessCell,
  AccessOfficial,
  AccessReach,
  AccessRole,
  AccessView,
  ExtraRole,
  OfficialRole,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useAccess,
  useInviteOfficial,
  useRemindOfficial,
  useRemoveOfficial,
} from "@academorix/oversight-api/react";
import { isApiError } from "@academorix/oversight-api";
import { Check, Ellipsis, Lock, Minus, PersonPlus } from "@gravity-ui/icons";
import {
  Button,
  Chip,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  Switch,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ExportMenu } from "@/components/export-menu";
import { PersonAvatar, QueryState } from "@/components/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { MenuButton } from "@/components/menu-button";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlayConfirm } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { ActionLink } from "@/components/pressable";
import {
  Block,
  Ltr,
  SettingsPage,
  StateChip,
  SubSheet,
  useFail,
  useRoleName,
  useSettingsStack,
} from "@/components/settings/parts";
import { useFmt, sameDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { settingsHref } from "@/lib/settings-window";

/*
 * Settings: officials and roles (design canvas, board CcRoles). Who signs in, the roles each
 * person holds and what they reach, the one official who needs someone, and the matrix of what
 * each role may do. An invitation and a removal go to the approver first; the server says what
 * each row allows.
 */

function useReachText() {
  const { t, td, text } = useI18n();
  const names = useNames();
  return (reach: AccessReach, authority: string) => {
    switch (reach.kind) {
      case "all":
        return t("oversight.access.reach.all", { authority });
      case "office":
        return names.office(reach.officeId);
      case "sport":
        return t("oversight.access.reach.sport", {
          sport: td(`oversight.sport.${reach.sport}`, reach.sport),
          organisation: text(reach.organisation),
        });
      case "public_facts":
        return t("oversight.access.reach.publicFacts");
      case "read_only":
        return t("oversight.access.reach.readOnly", { authority });
    }
  };
}

function InviteSheet({ view, session }: { view: AccessView; session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const invite = useInviteOfficial();
  const fail = useFail("oversight.access.error.");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [reach, setReach] = useState<string | null>(null);
  const [extra, setExtra] = useState<readonly ExtraRole[]>([]);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const domain = view.invite.emailDomains[0] ?? "";
  const office = view.invite.offices.find((o) => o.officeId === reach);
  const dirty = email !== "" || role !== null || reach !== null || extra.length > 0;

  const send = () => {
    setErrors([]);
    invite.mutate(
      {
        email,
        role: (role ?? "") as OfficialRole,
        // The sample offers the whole authority or one office; administration is never asked for here.
        admin: false,
        reach:
          reach === "all"
            ? { allReach: true, officeIds: [], areaIds: [], sports: null }
            : { allReach: false, officeIds: reach ? [reach] : [], areaIds: [], sports: null },
        extraRoles: extra,
      },
      {
        onSuccess: () => {
          notify.success(t("oversight.access.invite.done", { approver: text(view.approver.name) }));
          hide();
        },
        onError: (error) => {
          if (isApiError(error, "invalid_argument") && error.details.length)
            setErrors(error.details.map((d) => d.field));
          else fail(error);
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={dirty}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={invite.isPending} size="sm" variant="primary" onPress={send}>
            {t("oversight.access.invite.send")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.officials")}
      title={t("oversight.access.invite.title")}
    >
      <TextField
        isRequired
        className="w-full"
        isInvalid={errors.includes("email")}
        type="email"
        value={email}
        onChange={setEmail}
      >
        <Label>{t("oversight.access.invite.email")}</Label>
        <Input className="text-base sm:text-sm" dir="ltr" placeholder={`name@${domain}`} />
        <Description>{t("oversight.access.invite.emailHint", { domain })}</Description>
        <FieldError>{t("oversight.access.invite.emailError", { domain })}</FieldError>
      </TextField>
      <Picker
        isRequired
        description={
          role ? td(`oversight.access.roleHint.${role}`, "") : t("oversight.access.invite.roleHint")
        }
        errorMessage={errors.includes("role") ? t("oversight.access.invite.roleError") : undefined}
        isInvalid={errors.includes("role")}
        label={t("oversight.access.invite.role")}
        options={view.invite.roles.map((r) => ({ id: r, label: roleName(r) }))}
        value={role}
        onChange={setRole}
      />
      <Picker
        isRequired
        description={
          office
            ? t("oversight.access.invite.reachOffice", {
                count: office.academies,
                n: n(office.academies),
              })
            : t("oversight.access.invite.reachHint")
        }
        errorMessage={
          errors.includes("reach") ? t("oversight.access.invite.reachError") : undefined
        }
        isInvalid={errors.includes("reach")}
        label={t("oversight.access.invite.reach")}
        options={[
          {
            id: "all",
            label: t("oversight.access.reach.all", { authority: session.authority.shortName }),
          },
          ...view.invite.offices.map((o) => ({ id: o.officeId, label: names.office(o.officeId) })),
        ]}
        value={reach}
        onChange={setReach}
      />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("oversight.access.invite.extra")}</legend>
        {(["reviewer", "approver"] as const).map((r) => (
          <Switch
            key={r}
            className="w-full"
            isSelected={extra.includes(r)}
            onChange={(on: boolean) =>
              setExtra((prev) => (on ? [...prev, r] : prev.filter((x) => x !== r)))
            }
          >
            <Switch.Content className="flex w-full items-center justify-between gap-4">
              <span className="min-w-0">
                <Label className="block text-sm font-medium">{roleName(r)}</Label>
                <span className="block text-xs text-muted">
                  {t(`oversight.access.roleHint.${r}`)}
                </span>
              </span>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        ))}
      </fieldset>
      <Notice title={t("oversight.access.invite.note", { days: n(view.invite.validDays) })} />
      <p className="text-xs text-muted">
        {t("oversight.access.invite.by", {
          name: text(session.official.name),
          approver: text(view.approver.name),
        })}
      </p>
    </SubSheet>
  );
}

function Cell({ cell }: { cell: AccessCell }) {
  const { t, td } = useI18n();
  if (cell.kind === "yes")
    return (
      <span className="inline-flex items-center gap-1 text-success">
        <Check aria-hidden className="size-4" />
        <span className="sr-only">{t("oversight.access.cell.yes")}</span>
      </span>
    );
  if (cell.kind === "no")
    return (
      <span className="inline-flex text-muted">
        <Minus aria-hidden className="size-3.5 opacity-50" />
        <span className="sr-only">{t("oversight.access.cell.no")}</span>
      </span>
    );
  return (
    <span className="text-xs whitespace-nowrap">
      {cell.kind === "sport"
        ? td(`oversight.sport.${cell.sport}`, cell.sport)
        : t(`oversight.access.limit.${cell.limit}`)}
    </span>
  );
}

type MatrixRow = AccessView["matrix"][number]["rows"][number] & { group: string | null };

export function OfficialsSection({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n, time, day } = useFmt();
  const roleName = useRoleName();
  const reachText = useReachText();
  const stack = useSettingsStack();
  const access = useAccess();
  const remind = useRemindOfficial();
  const remove = useRemoveOfficial();
  const fail = useFail("oversight.access.error.");
  const [removing, setRemoving] = useState<AccessOfficial | null>(null);
  const [lastHolder, setLastHolder] = useState<AccessOfficial | null>(null);
  const authority = session.authority.shortName;
  const methodName = (key: string) => {
    const m = session.profile.signInMethods.find((x) => x.key === key);
    return m ? text(m.label) : key;
  };

  return (
    <QueryState query={access} rows={10}>
      {(view) => {
        const columns: SummaryColumn<AccessOfficial>[] = [
          {
            id: "official",
            header: t("oversight.access.col.official"),
            cell: (o) => (
              <span className="flex min-w-0 items-center gap-2.5">
                <PersonAvatar person={o.official} />
                <span className="min-w-0 leading-tight">
                  <span className="block font-medium">
                    {text(o.official.name)}
                    {o.isYou ? (
                      <span className="font-normal text-muted"> {t("oversight.access.you")}</span>
                    ) : null}
                  </span>
                  {o.email ? (
                    <span className="block text-xs text-muted">
                      <Ltr mono={false}>{o.email}</Ltr>
                    </span>
                  ) : null}
                </span>
              </span>
            ),
          },
          {
            id: "roles",
            header: t("oversight.access.col.roles"),
            cell: (o) => (
              <span className="flex flex-wrap gap-1">
                {[o.role, ...o.extraRoles].map((r) => (
                  <Chip key={r} size="sm" variant="soft">
                    <Chip.Label>{roleName(r)}</Chip.Label>
                  </Chip>
                ))}
              </span>
            ),
          },
          {
            id: "reach",
            header: t("oversight.access.col.reach"),
            cell: (o) => reachText(o.reach, authority),
          },
          {
            id: "signIn",
            header: t("oversight.access.col.signIn"),
            cell: (o) =>
              o.status === "waiting_approval" ? (
                <StateChip label={t("oversight.access.status.waiting_approval")} tone="waiting" />
              ) : o.blocked ? (
                <StateChip label={t("oversight.access.signIn.none")} tone="problem" />
              ) : (
                <span className="flex flex-wrap gap-1">
                  {o.signIn.methods.map((m) => (
                    <Chip key={m} size="sm" variant="soft">
                      <Chip.Label>{methodName(m)}</Chip.Label>
                    </Chip>
                  ))}
                  {o.signIn.passkey ? (
                    <Chip size="sm" variant="soft">
                      <Chip.Label>{t("oversight.access.signIn.passkey")}</Chip.Label>
                    </Chip>
                  ) : null}
                </span>
              ),
          },
          {
            id: "active",
            header: t("oversight.access.col.lastActive"),
            cell: (o) =>
              o.status === "suspended" ? (
                <StateChip label={t("oversight.access.status.suspended")} tone="waiting" />
              ) : o.status === "removal_waiting" ? (
                <StateChip label={t("oversight.access.status.removal_waiting")} tone="waiting" />
              ) : o.lastActiveAt === null ? (
                <span className="text-muted">{t("oversight.access.active.never")}</span>
              ) : o.isYou ? (
                t("oversight.access.active.now")
              ) : sameDay(o.lastActiveAt, session.now) ? (
                t("oversight.access.active.today", { time: time(o.lastActiveAt) })
              ) : (
                `${day(o.lastActiveAt)} ${time(o.lastActiveAt)}`
              ),
          },
          {
            id: "actions",
            header: t("oversight.access.col.actions"),
            align: "end",
            cell: (o) =>
              o.can.remove || o.can.remind ? (
                <MenuButton
                  label={t("oversight.access.more", { name: text(o.official.name) })}
                  renderTrigger={(open) => (
                    <IconButton
                      label={t("oversight.access.more", { name: text(o.official.name) })}
                      onPress={open}
                    >
                      <Ellipsis aria-hidden className="size-4" />
                    </IconButton>
                  )}
                  onAction={(key) => {
                    if (key === "remove") setRemoving(o);
                    if (key === "remind")
                      remind.mutate(
                        { officialId: o.official.id },
                        {
                          onSuccess: () => notify.success(t("oversight.access.remind.done")),
                          onError: fail,
                        },
                      );
                  }}
                >
                  {o.can.remind ? (
                    <Dropdown.Item id="remind" textValue={t("oversight.access.remind.action")}>
                      <Label>{t("oversight.access.remind.action")}</Label>
                    </Dropdown.Item>
                  ) : null}
                  {o.can.remove ? (
                    <Dropdown.Item
                      id="remove"
                      textValue={t(
                        o.status === "waiting_approval"
                          ? "oversight.access.remove.withdraw"
                          : "oversight.access.remove.action",
                      )}
                      variant="danger"
                    >
                      <Label>
                        {t(
                          o.status === "waiting_approval"
                            ? "oversight.access.remove.withdraw"
                            : "oversight.access.remove.action",
                        )}
                      </Label>
                    </Dropdown.Item>
                  ) : null}
                </MenuButton>
              ) : null,
          },
        ];

        const rows: MatrixRow[] = view.matrix.flatMap((g) =>
          g.rows.map((r, i) => ({
            ...r,
            group: i === 0 ? t(`oversight.access.group.${g.key}`) : null,
          })),
        );
        const matrix: SummaryColumn<MatrixRow>[] = [
          {
            id: "ability",
            header: t("oversight.access.matrix.ability"),
            cell: (r) => (
              <span className="block min-w-52">
                {r.group ? (
                  <span className="block text-xs font-semibold text-muted">{r.group}</span>
                ) : null}
                <span className="block">{t(`oversight.access.ability.${r.ability}`)}</span>
                <span className="block text-xs text-muted">
                  {td(`oversight.access.abilityNote.${r.ability}`, "")}
                </span>
              </span>
            ),
          },
          ...view.roles.map(({ role, people }): SummaryColumn<MatrixRow> => ({
            id: role,
            header: `${roleName(role)} · ${n(people)}`,
            cell: (r) => <Cell cell={r.cells[role as AccessRole]} />,
          })),
        ];
        const attention = view.attention;
        const exportRoles = () => ({
          head: [
            t("oversight.access.col.official"),
            t("oversight.access.col.roles"),
            t("oversight.access.col.reach"),
            t("oversight.access.col.signIn"),
            t("oversight.access.col.lastActive"),
          ],
          rows: view.officials.map((o) => [
            text(o.official.name),
            [o.role, ...o.extraRoles].map(roleName).join("; "),
            reachText(o.reach, authority),
            o.status === "waiting_approval"
              ? t("oversight.access.status.waiting_approval")
              : o.blocked
                ? t("oversight.access.signIn.none")
                : [
                    ...o.signIn.methods.map(methodName),
                    ...(o.signIn.passkey ? [t("oversight.access.signIn.passkey")] : []),
                  ].join("; "),
            o.status === "suspended"
              ? t("oversight.access.status.suspended")
              : o.status === "removal_waiting"
                ? t("oversight.access.status.removal_waiting")
                : o.lastActiveAt === null
                  ? t("oversight.access.active.never")
                  : `${day(o.lastActiveAt)} ${time(o.lastActiveAt)}`,
          ]),
        });

        return (
          <SettingsPage
            wide
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <ExportMenu
                  build={exportRoles}
                  fileName="officials-and-roles"
                  session={session}
                  surface="roles"
                />
                {view.can.invite ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={() => stack.show(<InviteSheet session={session} view={view} />)}
                  >
                    <PersonPlus aria-hidden className="size-4" />
                    {t("oversight.access.invite.title")}
                  </Button>
                ) : null}
              </div>
            }
            description={t("oversight.access.description", {
              authority: text(session.authority.name),
              host: session.authority.hosts.officials,
            })}
            title={t("oversight.settings.nav.officials")}
          >
            {attention ? (
              <Notice
                kind="warning"
                title={t("oversight.access.attention.title", {
                  name: text(attention.official.name),
                })}
              >
                <span className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    {t("oversight.access.attention.body", { time: time(attention.since) })}
                  </span>
                  {attention.reminded ? (
                    <StateChip label={t("oversight.access.remind.sent")} tone="done" />
                  ) : view.can.invite ? (
                    <Button
                      isPending={remind.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        remind.mutate(
                          { officialId: attention.official.id },
                          {
                            onSuccess: () => notify.success(t("oversight.access.remind.done")),
                            onError: fail,
                          },
                        )
                      }
                    >
                      {t("oversight.access.remind.action")}
                    </Button>
                  ) : null}
                </span>
              </Notice>
            ) : null}

            <Block
              aside={<span className="text-sm text-muted">{n(view.officials.length)}</span>}
              title={t("oversight.access.officials")}
            >
              <SummaryTable
                caption={t("oversight.access.officials")}
                columns={columns}
                getRowId={(o) => o.official.id}
                minWidth={880}
                rows={view.officials}
              />
              <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>
                  {t("oversight.access.foot", {
                    count: view.officials.length,
                    officials: n(view.officials.length),
                    offices: n(view.offices),
                    approver: text(view.approver.name),
                  })}
                </span>
                {session.can.viewAudit ? (
                  <ActionLink href={settingsHref("audit")}>
                    {t("oversight.settings.nav.audit")}
                  </ActionLink>
                ) : null}
              </p>
            </Block>

            <Block
              aside={<span className="text-sm text-muted">{n(view.roles.length)}</span>}
              title={t("oversight.access.roles")}
            >
              <SummaryTable
                caption={t("oversight.access.roles")}
                columns={matrix}
                getRowId={(r) => r.ability}
                minWidth={1280}
                rows={rows}
              />
              <p className="flex items-start gap-2 text-sm">
                <Lock aria-hidden className="mt-1 size-4 shrink-0 text-muted" />
                <span>
                  {t("oversight.access.never.what")}{" "}
                  <span className="font-semibold">
                    {t("oversight.access.never.answer", { authority })}
                  </span>
                </span>
              </p>
            </Block>

            <OverlayConfirm
              body={
                removing
                  ? t(
                      removing.status === "waiting_approval"
                        ? "oversight.access.remove.withdrawBody"
                        : "oversight.access.remove.body",
                      { name: text(removing.official.name), approver: text(view.approver.name) },
                    )
                  : undefined
              }
              confirmLabel={t(
                removing?.status === "waiting_approval"
                  ? "oversight.access.remove.withdraw"
                  : "oversight.access.remove.send",
              )}
              isOpen={removing !== null}
              isPending={remove.isPending}
              title={t("oversight.access.remove.title", {
                name: removing ? text(removing.official.name) : "",
              })}
              tone="danger"
              onCancel={() => setRemoving(null)}
              onConfirm={() => {
                if (!removing) return;
                const target = removing;
                remove.mutate(
                  { officialId: target.official.id },
                  {
                    onSuccess: () => {
                      notify.success(
                        t(
                          target.status === "waiting_approval"
                            ? "oversight.access.remove.withdrawn"
                            : "oversight.access.remove.done",
                          { approver: text(view.approver.name) },
                        ),
                      );
                      setRemoving(null);
                    },
                    onError: (error) => {
                      setRemoving(null);
                      if (
                        isApiError(error, "failed_precondition") &&
                        error.reason === "last_holder"
                      )
                        setLastHolder(target);
                      else fail(error);
                    },
                  },
                );
              }}
            />
            <OverlayConfirm
              body={
                lastHolder
                  ? t("oversight.access.lastHolder.body", {
                      authority,
                      role: roleName(lastHolder.role),
                    })
                  : undefined
              }
              confirmLabel={t("oversight.access.lastHolder.give")}
              isOpen={lastHolder !== null}
              title={t("oversight.access.lastHolder.title", {
                name: lastHolder ? text(lastHolder.official.name) : "",
              })}
              onCancel={() => setLastHolder(null)}
              onConfirm={() => {
                setLastHolder(null);
                stack.show(<InviteSheet session={session} view={view} />);
              }}
            />
          </SettingsPage>
        );
      }}
    </QueryState>
  );
}
