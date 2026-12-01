import {
  type AccessOfficial,
  type AccessView,
  type AuthorityReach,
  type ExtraRole,
  type OfficialRole,
  type OversightSession,
} from "@academorix/oversight-api";
import {
  useAccess,
  useIntentKey,
  useInviteOfficial,
  useMember,
  useUpdateOfficial,
} from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, TextField } from "@heroui/react";
import { useState } from "react";

import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { FieldLabel } from "@/components/field-label/field-label";
import { Loading } from "@/components/kit/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { Picker } from "@/components/picker/picker";
import { ReachPicker } from "@/components/reach-picker/reach-picker";
import { SwitchRow } from "@/components/settings/switch-row";
import { Ltr, SubSheet, useRoleName, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  changesOf,
  isChanged,
  memberDraftOf,
  reachGrantOf,
  roleChoices,
  type MemberDraft,
} from "@/functions/members.function";
import { notify } from "@/components/notify/notify";
import { knownFields } from "@/functions/write-failure.function";

/*
 * Settings, officials: the form that invites an official and the one that changes a member's role,
 * administration and reach. The reach is the one picker (`components/reach-picker.tsx`): the whole authority,
 * some offices, some areas or some sports, only what the server offers the caller. A change sends the revision
 * the member was read at and says "This changed while you were editing" (the shared conflict guard) when it is
 * stale. Single sign-on, the directory and SCIM never make or change an administrator and never lift a
 * suspension: it is said where administration is asked for. Every write sends the form's intent key.
 */

const ERROR_PREFIX = "oversight.access.error.";
const INVITE_FIELDS = ["email", "role", "reach", "admin"] as const;
const EDIT_FIELDS = ["role", "reach", "admin"] as const;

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
  const wait = useRetryAfter(invite.error);
  const fail = useWriteFail(ERROR_PREFIX);
  // One key for this form: a press after a failure nobody saw replays the first, never invites twice.
  const intent = useIntentKey();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [reach, setReach] = useState<AuthorityReach | null>(null);
  const [admin, setAdmin] = useState(false);
  const [extra, setExtra] = useState<readonly ExtraRole[]>([]);
  const [invalid, setInvalid] = useState<readonly (typeof INVITE_FIELDS)[number][]>([]);
  const domain = view.invite.emailDomains[0] ?? "";
  const dirty = email !== "" || role !== null || reach !== null || admin || extra.length > 0;

  const send = () => {
    setInvalid([]);
    // The picker holds a reach only when it is whole; the server says the rest.
    if (reach === null) {
      setInvalid(["reach"]);
      return;
    }
    invite.mutate(
      {
        email,
        role: (role ?? "") as OfficialRole,
        admin: administrator && admin,
        reach,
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
          <Button
            isDisabled={wait.waiting}
            isPending={invite.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {t("oversight.access.invite.send")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.officials")}
      title={t("oversight.access.invite.title")}
    >
      <RateLimitNotice error={invite.error} />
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
        onChange={(next) => {
          setReach(next);
          setInvalid((prev) => prev.filter((f) => f !== "reach"));
        }}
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
  member,
  view,
  authority,
  administrator,
  reload,
}: {
  /** The member as the server holds them now: its revision is the one a save is checked against. */
  member: AccessOfficial;
  view: AccessView;
  authority: string;
  administrator: boolean;
  reload: () => Promise<string | undefined>;
}) {
  const { t, td, text } = useI18n();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const update = useUpdateOfficial();
  const wait = useRetryAfter(update.error);
  const fail = useWriteFail(ERROR_PREFIX);
  const intent = useIntentKey();
  const guard = useEditGuard({ revision: member.revision, reload, intent });
  // The form works on the member it opened on: what changed since is the guard's to say, and what is
  // typed stays until the person loads the current version.
  const [opened] = useState(member);
  const [draft, setDraft] = useState<MemberDraft>(() => memberDraftOf(opened));
  const [invalid, setInvalid] = useState<readonly (typeof EDIT_FIELDS)[number][]>([]);
  const change = changesOf(opened, draft);
  const fixedReach = reachGrantOf(opened.reach) === null;
  // Your own role and administration are another administrator's to change (`own_account`).
  const own = opened.isYou;

  const save = () => {
    if (guard.changed) return;
    setInvalid([]);
    update.mutate(
      { officialId: opened.official.id, ...change, ...guard.field },
      {
        intentKey: intent,
        onSuccess: (answer) => {
          guard.saved(answer.revision);
          notify.success(t("oversight.access.edit.done", { name: text(opened.official.name) }));
          hide();
        },
        onError: (error) => {
          if (guard.failed(error)) return;
          const failure = fail(error, ["fields"]);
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
            isDisabled={!isChanged(change) || !administrator || guard.changed || wait.waiting}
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
      title={t("oversight.access.edit.title", { name: text(opened.official.name) })}
    >
      {guard.notice}
      <RateLimitNotice error={update.error} />
      {opened.email ? (
        <p className="text-sm text-muted">
          <Ltr mono={false}>{opened.email}</Ltr>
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
        options={roleChoices(view.invite.roles, opened.role).map((r) => ({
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
          value={draft.reach}
          onChange={(reach) => {
            setDraft((d) => ({ ...d, reach }));
            setInvalid((prev) => prev.filter((f) => f !== "reach"));
          }}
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
 * Changes one member. It reads the member by id (`getMember`, with the revision a save is checked
 * against), so loading the current version after "This changed while you were editing" asks the server
 * for the member again and takes its revision, keeping what was typed.
 */
export function EditOfficialSheet({
  officialId,
  authority,
  administrator,
}: {
  officialId: string;
  /** The authority's short name, for "All of ...". */
  authority: string;
  /** `session.can.administrator`. */
  administrator: boolean;
}) {
  const { t } = useI18n();
  const access = useAccess();
  const member = useMember(officialId);

  if (access.data && member.data)
    return (
      <EditForm
        administrator={administrator}
        authority={authority}
        member={member.data}
        reload={async () => (await member.refetch()).data?.revision}
        view={access.data}
      />
    );
  const failed = member.isError ? member : access.isError ? access : null;
  return (
    <SubSheet
      kicker={t("oversight.settings.nav.officials")}
      title={t("oversight.settings.nav.officials")}
    >
      {failed ? (
        <ErrorState
          error={failed.error}
          onRetry={() => {
            void failed.refetch();
          }}
        />
      ) : (
        <Loading rows={4} />
      )}
    </SubSheet>
  );
}
