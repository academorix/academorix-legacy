import {
  ApiError,
  type AccessOfficial,
  type AccessView,
  type ExtraRole,
  type OfficialRole,
  type OversightSession,
} from "@academorix/oversight-api";
import {
  useAccess,
  useIntentKey,
  useInviteOfficial,
  useUpdateOfficial,
} from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, TextField } from "@heroui/react";
import { useState } from "react";

import { FieldLabel } from "@/components/field-label";
import { Loading } from "@/components/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { Notice } from "@/components/notice";
import { OverlayCancel } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SwitchRow } from "@/components/settings/switch-row";
import { Ltr, SubSheet, useRoleName, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  changesOf,
  isChanged,
  memberDraftOf,
  reachChoiceOf,
  reachInputOf,
  roleChoices,
  type MemberDraft,
  type ReachChoice,
} from "@/lib/members";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { knownFields } from "@/lib/write-failure";

/*
 * Settings, officials: the form that invites an official and the one that changes a member's role,
 * administration and reach. The contract takes the whole authority or one office as a reach; an area or a
 * sport limit is refused, so the form says so and offers neither. Single sign-on, the directory and SCIM
 * never make or change an administrator and never lift a suspension: it is said where administration is
 * asked for. Every write sends the form's intent key.
 */

const ERROR_PREFIX = "oversight.access.error.";
const INVITE_FIELDS = ["email", "role", "reach", "admin"] as const;
const EDIT_FIELDS = ["role", "reach", "admin"] as const;

/** The reach picker: the whole authority, or one office. Never an area or a sport. */
function ReachPicker({
  view,
  authority,
  value,
  onChange,
  invalid,
  isRequired = true,
}: {
  view: AccessView;
  /** The authority's short name, for "All of ...". */
  authority: string;
  value: string | null;
  onChange: (id: string | null) => void;
  invalid: boolean;
  isRequired?: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const office = view.invite.offices.find((o) => o.officeId === value);
  return (
    <Picker
      description={
        office
          ? t("oversight.access.invite.reachOffice", {
              count: office.academies,
              n: n(office.academies),
            })
          : t("oversight.access.invite.reachUnavailable")
      }
      errorMessage={invalid ? t("oversight.access.invite.reachError") : undefined}
      isInvalid={invalid}
      isRequired={isRequired}
      label={t("oversight.access.invite.reach")}
      options={[
        { id: "all", label: t("oversight.access.reach.all", { authority }) },
        ...view.invite.offices.map((o) => ({ id: o.officeId, label: names.office(o.officeId) })),
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

const choiceOfId = (id: string | null): ReachChoice | null =>
  id === null ? null : id === "all" ? { kind: "all" } : { kind: "office", officeId: id };
const idOfChoice = (choice: ReachChoice | null): string | null =>
  choice === null ? null : choice.kind === "all" ? "all" : choice.officeId;

/** The rule every sheet that asks for administration repeats: the directory never gives or changes it. */
function DirectoryRule() {
  const { t } = useI18n();
  return <Notice title={t("oversight.access.directoryRule")} />;
}

export function InviteSheet({
  view,
  session,
  administrator,
}: {
  view: AccessView;
  session: OversightSession;
  /** The identity service's answer for the caller: only an administrator makes one. */
  administrator: boolean;
}) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const invite = useInviteOfficial();
  const fail = useWriteFail(ERROR_PREFIX);
  // One key for this form: a press after a failure nobody saw replays the first, never invites twice.
  const intent = useIntentKey();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [reach, setReach] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [extra, setExtra] = useState<readonly ExtraRole[]>([]);
  const [invalid, setInvalid] = useState<readonly (typeof INVITE_FIELDS)[number][]>([]);
  const domain = view.invite.emailDomains[0] ?? "";
  const dirty = email !== "" || role !== null || reach !== null || admin || extra.length > 0;

  const send = () => {
    setInvalid([]);
    const choice = choiceOfId(reach);
    invite.mutate(
      {
        email,
        role: (role ?? "") as OfficialRole,
        admin: administrator && admin,
        reach: choice
          ? reachInputOf(choice)
          : { allReach: false, officeIds: [], areaIds: [], sports: null },
        extraRoles: extra,
      },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.access.invite.done", { approver: text(view.approver.name) }));
          hide();
        },
        onError: (error) => {
          const failure = fail(error, ["fields"]);
          setInvalid(knownFields(failure, INVITE_FIELDS));
          if (failure?.kind === "fields" && knownFields(failure, INVITE_FIELDS).length === 0)
            notify.error(t("oversight.settings.error.invalid_argument"));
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
        isInvalid={invalid.includes("email")}
        type="email"
        value={email}
        onChange={setEmail}
      >
        <FieldLabel>{t("oversight.access.invite.email")}</FieldLabel>
        <Input className="text-base sm:text-sm" dir="ltr" placeholder={`name@${domain}`} />
        <Description>{t("oversight.access.invite.emailHint", { domain })}</Description>
        <FieldError>{t("oversight.access.invite.emailError", { domain })}</FieldError>
      </TextField>
      <Picker
        isRequired
        description={
          role ? td(`oversight.access.roleHint.${role}`, "") : t("oversight.access.invite.roleHint")
        }
        errorMessage={invalid.includes("role") ? t("oversight.access.invite.roleError") : undefined}
        isInvalid={invalid.includes("role")}
        label={t("oversight.access.invite.role")}
        options={view.invite.roles.map((r) => ({ id: r, label: roleName(r) }))}
        value={role}
        onChange={setRole}
      />
      <ReachPicker
        authority={session.authority.shortName}
        invalid={invalid.includes("reach")}
        value={reach}
        view={view}
        onChange={setReach}
      />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("oversight.access.invite.extra")}</legend>
        {(["reviewer", "approver"] as const).map((r) => (
          <SwitchRow
            key={r}
            hint={t(`oversight.access.roleHint.${r}`)}
            isSelected={extra.includes(r)}
            label={roleName(r)}
            onChange={(on) => setExtra((prev) => (on ? [...prev, r] : prev.filter((x) => x !== r)))}
          />
        ))}
      </fieldset>
      <div className="space-y-2">
        <SwitchRow
          hint={
            administrator
              ? t("oversight.access.admin.hint")
              : t("oversight.access.admin.onlyAdmins")
          }
          isDisabled={!administrator}
          isSelected={administrator && admin}
          label={t("oversight.access.admin.label")}
          onChange={setAdmin}
        />
        {invalid.includes("admin") ? (
          <p className="text-xs text-danger" role="alert">
            {t("oversight.access.admin.onlyAdmins")}
          </p>
        ) : null}
      </div>
      <DirectoryRule />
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

function EditForm({
  official,
  view,
  authority,
  administrator,
  onReload,
  reloading,
}: {
  official: AccessOfficial;
  view: AccessView;
  authority: string;
  administrator: boolean;
  onReload: () => void;
  reloading: boolean;
}) {
  const { t, td, text } = useI18n();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const update = useUpdateOfficial();
  const fail = useWriteFail(ERROR_PREFIX);
  const intent = useIntentKey();
  const [draft, setDraft] = useState<MemberDraft>(() => memberDraftOf(official));
  const [invalid, setInvalid] = useState<readonly (typeof EDIT_FIELDS)[number][]>([]);
  const [stale, setStale] = useState(false);
  const change = changesOf(official, draft);
  const fixedReach = reachChoiceOf(official.reach) === null;
  // Your own role and administration are another administrator's to change (`own_account`).
  const own = official.isYou;

  const save = () => {
    setInvalid([]);
    setStale(false);
    update.mutate(
      { officialId: official.official.id, ...change },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.access.edit.done", { name: text(official.official.name) }));
          hide();
        },
        onError: (error) => {
          const failure = fail(error, ["fields", "stale"]);
          if (failure?.kind === "stale") setStale(true);
          setInvalid(knownFields(failure, EDIT_FIELDS));
          if (failure?.kind === "fields" && knownFields(failure, EDIT_FIELDS).length === 0)
            notify.error(t("oversight.settings.error.invalid_argument"));
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={isChanged(change)}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={!isChanged(change) || !administrator}
            isPending={update.isPending}
            size="sm"
            variant="primary"
            onPress={save}
          >
            {t("oversight.access.edit.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.officials")}
      title={t("oversight.access.edit.title", { name: text(official.official.name) })}
    >
      {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
      {official.email ? (
        <p className="text-sm text-muted">
          <Ltr mono={false}>{official.email}</Ltr>
        </p>
      ) : null}
      {own ? <Notice title={t("oversight.access.edit.own")} /> : null}
      <Picker
        description={td(`oversight.access.roleHint.${draft.role}`, "")}
        errorMessage={invalid.includes("role") ? t("oversight.access.invite.roleError") : undefined}
        isDisabled={own || !administrator}
        isInvalid={invalid.includes("role")}
        isRequired
        label={t("oversight.access.invite.role")}
        options={roleChoices(view.invite.roles, official.role).map((r) => ({
          id: r,
          label: roleName(r),
        }))}
        value={draft.role}
        onChange={(id) => id && setDraft({ ...draft, role: id as OfficialRole })}
      />
      {fixedReach ? (
        <p className="text-sm">
          <span className="block font-medium">{t("oversight.access.invite.reach")}</span>
          <span className="text-muted">{t("oversight.access.edit.reachFixed")}</span>
        </p>
      ) : (
        <ReachPicker
          authority={authority}
          invalid={invalid.includes("reach")}
          isRequired
          value={idOfChoice(draft.reach)}
          view={view}
          onChange={(id) => setDraft({ ...draft, reach: choiceOfId(id) })}
        />
      )}
      <div className="space-y-2">
        <SwitchRow
          hint={
            own
              ? t("oversight.access.edit.own")
              : administrator
                ? t("oversight.access.admin.hint")
                : t("oversight.access.admin.onlyAdmins")
          }
          isDisabled={own || !administrator}
          isSelected={draft.admin}
          label={t("oversight.access.admin.label")}
          onChange={(admin) => setDraft({ ...draft, admin })}
        />
      </div>
      <DirectoryRule />
      <p className="text-xs text-muted">{t("oversight.access.edit.audited")}</p>
    </SubSheet>
  );
}

/**
 * Changes one member. It reads the member from the access view by id, so a reload (after "someone
 * changed this") starts the form again from what the server holds now.
 */
export function EditOfficialSheet({
  officialId,
  authority,
  administrator,
}: {
  officialId: string;
  /** The authority's short name, for "All of ...". */
  authority: string;
  administrator: boolean;
}) {
  const { t } = useI18n();
  const access = useAccess();
  // A new key remounts the form from the record as it is now.
  const [version, setVersion] = useState(0);
  const [reloading, setReloading] = useState(false);
  const official = access.data?.officials.find((o) => o.official.id === officialId);

  const reload = () => {
    setReloading(true);
    void access.refetch().finally(() => {
      setReloading(false);
      setVersion((v) => v + 1);
    });
  };

  if (access.data && official)
    return (
      <EditForm
        key={version}
        administrator={administrator}
        authority={authority}
        official={official}
        reloading={reloading}
        view={access.data}
        onReload={reload}
      />
    );
  return (
    <SubSheet
      kicker={t("oversight.settings.nav.officials")}
      title={t("oversight.settings.nav.officials")}
    >
      {access.isError ? (
        <ErrorState error={access.error} onRetry={() => void access.refetch()} />
      ) : access.data ? (
        <ErrorState error={new ApiError("not_found", "Not found.")} />
      ) : (
        <Loading rows={4} />
      )}
    </SubSheet>
  );
}
