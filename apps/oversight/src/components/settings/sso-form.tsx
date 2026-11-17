import {
  type AccessRole,
  type DirectoryConnection,
  type OversightSession,
} from "@academorix/oversight-api";
import {
  useDirectoryConnection,
  useIntentKey,
  useSaveDirectoryConnection,
} from "@academorix/oversight-api/react";
import { FilePlus, TrashBin } from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, TextArea, TextField } from "@heroui/react";
import { useRef, useState } from "react";

import { FieldLabel } from "@/components/field-label";
import { Loading } from "@/components/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice";
import { OverlayCancel } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SwitchRow } from "@/components/settings/switch-row";
import { SubSheet, useRoleName, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  certificateFileFits,
  certificateFromText,
  draftOf,
  emptyGroup,
  inputOf,
  isChanged,
  problemOf,
  problemsFromServer,
  validateDraft,
  type DirectoryDraft,
  type GroupDraft,
  type GroupReach,
  type Problem,
} from "@/lib/directory-form";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";

/*
 * Settings, sign-in: the form that connects the authority's directory (SAML or OpenID Connect), maps its
 * attributes and says which group gives which role and reach. Secrets are write-only: the client secret is
 * typed and never shown again, and the SAML certificate is public text read from a chosen file on this
 * device (never uploaded as a file); an empty field keeps what is saved. A group gives a role and a
 * reach, never administration, and the form has no field for it.
 */

const ERROR_PREFIX = "oversight.sso.refused.";

const FIELDS = ["email", "name", "groups"] as const;

/** The words of one field's problem. */
function useProblemText(maxGroups: number) {
  const { t } = useI18n();
  return (problem: Problem | undefined) =>
    problem ? t(`oversight.sso.error.${problem.reason}`, { max: maxGroups }) : undefined;
}

function Text({
  label,
  value,
  onChange,
  problem,
  hint,
  isOptional,
  ltr = false,
  type = "text",
  autoComplete,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  problem?: string | undefined;
  hint?: string;
  isOptional?: boolean;
  ltr?: boolean;
  type?: "text" | "password" | "url";
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <TextField
      className="w-full"
      isInvalid={problem !== undefined}
      isRequired={!isOptional}
      type={type}
      value={value}
      onChange={onChange}
    >
      <FieldLabel optional={isOptional}>{label}</FieldLabel>
      <Input
        autoComplete={autoComplete}
        className="text-base sm:text-sm"
        dir={ltr ? "ltr" : undefined}
        placeholder={placeholder}
      />
      {hint ? <Description>{hint}</Description> : null}
      <FieldError>{problem}</FieldError>
    </TextField>
  );
}

/** The SAML certificate: a file read here, or the text pasted. It is public; a private key is refused. */
function CertificateField({
  value,
  onChange,
  problem,
  saved,
}: {
  value: string;
  onChange: (pem: string) => void;
  problem: string | undefined;
  saved: { ending: string } | null;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<"private_key" | "not_pem" | "too_large" | null>(null);

  const read = async (file: File | undefined) => {
    setRefusal(null);
    if (!file) return;
    // A certificate is a few kilobytes: a bigger file is not read at all.
    if (!certificateFileFits(file.size)) {
      setRefusal("too_large");
      return;
    }
    const result = certificateFromText(await file.text());
    if (!result.ok) {
      // A private key is dropped whole: nothing of it is kept.
      onChange("");
      setChosen(null);
      setRefusal(result.reason);
    } else {
      setChosen(file.name);
      onChange(result.pem);
    }
    // The same file can be chosen again after a change of mind.
    if (input.current) input.current.value = "";
  };

  const message = refusal !== null ? t(`oversight.sso.cert.refused.${refusal}`) : problem;
  return (
    <div className="space-y-2">
      <TextField
        className="w-full"
        isInvalid={message !== undefined}
        isRequired={saved === null}
        value={value}
        onChange={(v) => {
          setChosen(null);
          setRefusal(null);
          onChange(v);
        }}
      >
        <FieldLabel optional={saved !== null}>{t("oversight.sso.saml.certificate")}</FieldLabel>
        <TextArea
          fullWidth
          className="font-mono text-base sm:text-sm"
          dir="ltr"
          placeholder={t("oversight.sso.cert.placeholder")}
          rows={5}
          spellCheck={false}
        />
        <Description>
          {saved
            ? t("oversight.sso.cert.keep", { ending: saved.ending })
            : t("oversight.sso.cert.first")}
        </Description>
        <FieldError>{message}</FieldError>
      </TextField>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          hidden
          accept=".pem,.crt,.cer,text/plain"
          tabIndex={-1}
          type="file"
          onChange={(e) => void read(e.target.files?.[0])}
        />
        <Button size="sm" variant="secondary" onPress={() => input.current?.click()}>
          <FilePlus aria-hidden className="size-4" />
          {t("oversight.sso.cert.choose")}
        </Button>
        {chosen ? (
          <span className="text-sm text-muted">
            {t("oversight.sso.cert.read", { name: chosen })}
          </span>
        ) : null}
        {value ? (
          <Button
            size="sm"
            variant="tertiary"
            onPress={() => {
              setChosen(null);
              setRefusal(null);
              onChange("");
            }}
          >
            {t("oversight.sso.cert.clear")}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted">{t("oversight.sso.cert.local")}</p>
    </div>
  );
}

const choiceOfId = (id: string | null, keep: GroupReach | null): GroupReach | null =>
  id === null
    ? null
    : id === "all"
      ? { kind: "all" }
      : id === "kept" && keep?.kind === "fixed"
        ? keep
        : { kind: "office", officeId: id };
const idOfChoice = (reach: GroupReach | null): string | null =>
  reach === null
    ? null
    : reach.kind === "all"
      ? "all"
      : reach.kind === "office"
        ? reach.officeId
        : "kept";

function GroupRow({
  index,
  group,
  roles,
  session,
  problems,
  onChange,
  onRemove,
}: {
  index: number;
  group: GroupDraft;
  roles: readonly AccessRole[];
  session: OversightSession;
  problems: readonly Problem[];
  onChange: (next: GroupDraft) => void;
  onRemove: () => void;
}) {
  const { t, text } = useI18n();
  const roleName = useRoleName();
  const names = useNames();
  const errorText = useProblemText(0);
  const at = `groupToRole[${index}]`;
  const offices = session.profile.organisation.offices;
  const savedOffice = group.reach?.kind === "office" ? group.reach.officeId : null;
  // A reach the form cannot edit (an area, several offices, a sport) stays a choice, exactly as saved.
  const options = [
    { id: "all", label: t("oversight.settings.signIn.reach.all") },
    ...offices.map((o) => ({ id: o.id, label: text(o.name) })),
    ...(savedOffice !== null && !offices.some((o) => o.id === savedOffice)
      ? [{ id: savedOffice, label: names.office(savedOffice) || savedOffice }]
      : []),
    ...(group.reach?.kind === "fixed"
      ? [{ id: "kept", label: t("oversight.sso.reach.kept") }]
      : []),
  ];
  const name = group.group.trim();
  return (
    <li className="space-y-3 rounded-surface border border-separator p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Text
            ltr
            label={t("oversight.settings.signIn.groups.group")}
            problem={errorText(problemOf(problems, `${at}.group`))}
            value={group.group}
            onChange={(v) => onChange({ ...group, group: v })}
          />
        </div>
        <IconButton
          className="mt-6"
          label={
            name
              ? t("oversight.sso.groups.remove", { name })
              : t("oversight.sso.groups.removeEmpty")
          }
          onPress={onRemove}
        >
          <TrashBin aria-hidden className="size-4" />
        </IconButton>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Picker
          isRequired
          errorMessage={errorText(problemOf(problems, `${at}.role`))}
          isInvalid={problemOf(problems, `${at}.role`) !== undefined}
          label={t("oversight.settings.signIn.groups.role")}
          options={roles.map((r) => ({ id: r, label: roleName(r) }))}
          value={group.role === "" ? null : group.role}
          onChange={(id) => onChange({ ...group, role: (id ?? "") as AccessRole | "" })}
        />
        <Picker
          isRequired
          errorMessage={errorText(problemOf(problems, `${at}.reach`))}
          isInvalid={problemOf(problems, `${at}.reach`) !== undefined}
          label={t("oversight.settings.signIn.groups.reach")}
          options={options}
          value={idOfChoice(group.reach)}
          onChange={(id) => onChange({ ...group, reach: choiceOfId(id, group.reach) })}
        />
      </div>
    </li>
  );
}

function ConnectionForm({
  connection,
  session,
  onReload,
  reloading,
}: {
  connection: DirectoryConnection;
  session: OversightSession;
  onReload: () => void;
  reloading: boolean;
}) {
  const { t } = useI18n();
  const { hide } = useSettingsStack();
  const save = useSaveDirectoryConnection();
  const fail = useWriteFail(ERROR_PREFIX);
  const intent = useIntentKey();
  const [draft, setDraft] = useState<DirectoryDraft>(() => draftOf(connection));
  const [problems, setProblems] = useState<readonly Problem[]>([]);
  const [stale, setStale] = useState(false);
  const counter = useRef(connection.groupToRole.length);
  const errorText = useProblemText(connection.options.maxGroups);
  const changed = isChanged(connection, draft);
  const savedEnding = connection.saml?.certificate.fingerprintEnding ?? null;
  const hasSecret = connection.oidc?.clientSecretSet === true;
  const set = (patch: Partial<DirectoryDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const saml = (patch: Partial<DirectoryDraft["saml"]>) =>
    setDraft((d) => ({ ...d, saml: { ...d.saml, ...patch } }));
  const oidc = (patch: Partial<DirectoryDraft["oidc"]>) =>
    setDraft((d) => ({ ...d, oidc: { ...d.oidc, ...patch } }));
  const p = (field: string) => errorText(problemOf(problems, field));

  const send = () => {
    setStale(false);
    const found = validateDraft(draft, {
      hasCertificate: savedEnding !== null && connection.protocol === "saml",
      hasSecret: hasSecret && connection.protocol === "oidc",
      maxGroups: connection.options.maxGroups,
      roles: connection.options.roles,
    });
    setProblems(found);
    if (found.length > 0) {
      notify.error(t("oversight.settings.error.invalid_argument"));
      return;
    }
    save.mutate(
      { ...inputOf(draft), revision: connection.revision },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.sso.form.saved"));
          hide();
        },
        onError: (error) => {
          const failure = fail(error, ["fields", "person", "stale"]);
          if (failure?.kind === "stale") setStale(true);
          if (failure?.kind === "fields" || failure?.kind === "person") {
            const marked = problemsFromServer(failure.fields);
            setProblems(marked);
            if (marked.length === 0) notify.error(t("oversight.settings.error.invalid_argument"));
          }
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={changed}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={!changed}
            isPending={save.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {t("oversight.sso.form.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.signIn")}
      title={t("oversight.sso.form.title")}
      width="wide"
    >
      {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
      <Notice title={t("oversight.sso.form.note")} />
      <Text
        label={t("oversight.sso.form.provider")}
        hint={t("oversight.sso.form.providerHint")}
        problem={p("label")}
        value={draft.label}
        onChange={(label) => set({ label })}
      />
      <Picker
        isRequired
        label={t("oversight.settings.signIn.connection.protocol")}
        options={connection.options.protocols.map((id) => ({
          id,
          label: t(`oversight.settings.signIn.protocol.${id}`),
        }))}
        value={draft.protocol}
        onChange={(id) => id && set({ protocol: id === "oidc" ? "oidc" : "saml" })}
      />
      {draft.protocol === "saml" ? (
        <fieldset className="space-y-3">
          <legend className="type-section-title mb-2">{t("oversight.sso.saml.title")}</legend>
          <Text
            ltr
            label={t("oversight.sso.saml.entity")}
            problem={p("saml.entityId")}
            value={draft.saml.entityId}
            onChange={(entityId) => saml({ entityId })}
          />
          <Text
            ltr
            hint={t("oversight.sso.https")}
            label={t("oversight.sso.saml.signIn")}
            placeholder={t("oversight.sso.https.placeholder")}
            problem={p("saml.signInUrl")}
            type="url"
            value={draft.saml.signInUrl}
            onChange={(signInUrl) => saml({ signInUrl })}
          />
          <CertificateField
            problem={p("saml.certificate")}
            saved={connection.protocol === "saml" && savedEnding ? { ending: savedEnding } : null}
            value={draft.saml.certificate}
            onChange={(certificate) => saml({ certificate })}
          />
        </fieldset>
      ) : (
        <fieldset className="space-y-3">
          <legend className="type-section-title mb-2">{t("oversight.sso.oidc.title")}</legend>
          <Text
            ltr
            hint={t("oversight.sso.https")}
            label={t("oversight.sso.oidc.issuer")}
            placeholder={t("oversight.sso.https.placeholder")}
            problem={p("oidc.issuer")}
            type="url"
            value={draft.oidc.issuer}
            onChange={(issuer) => oidc({ issuer })}
          />
          <Text
            ltr
            label={t("oversight.sso.oidc.clientId")}
            problem={p("oidc.clientId")}
            value={draft.oidc.clientId}
            onChange={(clientId) => oidc({ clientId })}
          />
          <Text
            ltr
            autoComplete="off"
            hint={
              hasSecret ? t("oversight.sso.oidc.secretSet") : t("oversight.sso.oidc.secretFirst")
            }
            isOptional={hasSecret && connection.protocol === "oidc"}
            label={t("oversight.sso.oidc.clientSecret")}
            problem={p("oidc.clientSecret")}
            type="password"
            value={draft.oidc.clientSecret}
            onChange={(clientSecret) => oidc({ clientSecret })}
          />
        </fieldset>
      )}
      <fieldset className="space-y-3">
        <legend className="type-section-title mb-1">
          {t("oversight.settings.signIn.attr.title")}
        </legend>
        <p className="text-sm text-muted">{t("oversight.sso.attributes.hint")}</p>
        {FIELDS.map((field) => (
          <Text
            key={field}
            ltr
            label={t(`oversight.settings.signIn.field.${field}`)}
            problem={p(`attributeMap.${field}`)}
            value={draft.attributeMap[field]}
            onChange={(v) => set({ attributeMap: { ...draft.attributeMap, [field]: v } })}
          />
        ))}
        <p className="text-xs text-muted">{t("oversight.settings.signIn.attr.never")}</p>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="type-section-title mb-1">
          {t("oversight.settings.signIn.groups.title")}
        </legend>
        <Notice title={t("oversight.access.directoryRule")}>
          {t("oversight.access.directoryRuleWhy")}
        </Notice>
        <SwitchRow
          hint={t("oversight.sso.jit.hint")}
          isSelected={draft.jit}
          label={t("oversight.sso.jit.label")}
          onChange={(jit) => set({ jit })}
        />
        {draft.groups.length === 0 ? (
          <p className="text-sm text-muted">{t("oversight.sso.groups.none")}</p>
        ) : (
          <ul className="space-y-3">
            {draft.groups.map((g, i) => (
              <GroupRow
                key={g.key}
                group={g}
                index={i}
                problems={problems}
                roles={connection.options.roles}
                session={session}
                onChange={(next) =>
                  set({ groups: draft.groups.map((x) => (x.key === g.key ? next : x)) })
                }
                onRemove={() => set({ groups: draft.groups.filter((x) => x.key !== g.key) })}
              />
            ))}
          </ul>
        )}
        {p("groupToRole") ? (
          <p className="text-xs text-danger" role="alert">
            {p("groupToRole")}
          </p>
        ) : null}
        <Button
          isDisabled={draft.groups.length >= connection.options.maxGroups}
          size="sm"
          variant="secondary"
          onPress={() => {
            counter.current += 1;
            set({ groups: [...draft.groups, emptyGroup(`n${counter.current}`)] });
          }}
        >
          {t("oversight.sso.groups.add")}
        </Button>
      </fieldset>
    </SubSheet>
  );
}

/** The connection form: it reads the connection by itself, so a reload starts the form from what the server holds now. */
export function EditConnectionSheet({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const query = useDirectoryConnection();
  const [version, setVersion] = useState(0);
  const [reloading, setReloading] = useState(false);

  const reload = () => {
    setReloading(true);
    void query.refetch().finally(() => {
      setReloading(false);
      setVersion((v) => v + 1);
    });
  };

  if (query.data)
    return (
      <ConnectionForm
        key={version}
        connection={query.data}
        reloading={reloading}
        session={session}
        onReload={reload}
      />
    );
  return (
    <SubSheet kicker={t("oversight.settings.nav.signIn")} title={t("oversight.sso.form.title")}>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Loading rows={5} />
      )}
    </SubSheet>
  );
}
