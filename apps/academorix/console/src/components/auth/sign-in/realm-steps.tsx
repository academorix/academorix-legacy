import { CircleInfo, Fingerprint, ShieldCheck } from "@gravity-ui/icons";
import { Button, Card, FieldError, Input, InputGroup, Label, Link, TextField } from "@heroui/react";
import type { RefObject } from "react";

import { ExternalLink, Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import type { RealmView, RealmWays } from "@/functions/sign-in-realm";

import { OrDivider, StepCard } from "./parts";

/*
 * The sign-in steps a realm adds (ADR 0056, ui.md 5e "Sign-in by realm"; boards AuthRealmSignIn,
 * AuthRealmStates, AuthRecovery):
 *
 *   UnknownRealmCard  an address nobody signs in at: one plain page, the same for a host that never
 *                     existed, a paused academy and a removed one; nothing is disclosed.
 *   AuthorityStep     officials: the authority's single sign-on, and a passkey for the reviewers it
 *                     invited. No password, no social sign-in, no email link (owner, 16 Nov).
 *   SsoStep           after the email, home-realm discovery found the company's single sign-on.
 *   HelpStep          "Can't sign in?": what happened, and the way out of each.
 */

type Found = Extract<RealmView, { status: "found" }>;

/** "This address isn't set up": a way to Academorix's own sign-in, and help. */
export function UnknownRealmCard({
  help,
  onPlatform,
}: {
  help: string | null;
  onPlatform: () => void;
}) {
  const t = useT();
  return (
    <Card className="space-y-4 p-5" data-testid="realm-unknown">
      <div className="space-y-1">
        <h1 className="type-h3">{t("auth.realm.unknown.title")}</h1>
        <p className="type-small text-muted">{t("auth.realm.unknown.body")}</p>
      </div>
      <Button fullWidth onPress={onPlatform}>
        {t("auth.realm.unknown.platform")}
      </Button>
      {help ? (
        <p className="text-center">
          <ExternalLink className="type-small" href={help}>
            {t("auth.realm.unknown.help")}
          </ExternalLink>
        </p>
      ) : null}
    </Card>
  );
}

/**
 * An authority's sign-in: its single sign-on first (required when it has one), then, for the
 * reviewers it invited from outside, the invitation's email and a passkey. A closed passkey prompt
 * is one neutral line, never red (ui.md 5g.8).
 */
export function AuthorityStep({
  realm,
  ways,
  email,
  onEmail,
  error,
  notice,
  busy,
  inputRef,
  onSso,
  onPasskey,
  onHelp,
}: {
  realm: Found;
  ways: RealmWays;
  email: string;
  onEmail: (value: string) => void;
  error: string | null;
  notice: string | null;
  busy: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onSso: (connection: string) => void;
  onPasskey: () => void;
  onHelp: () => void;
}) {
  const t = useT();
  const name = realm.shortName ?? realm.name;
  const sso = ways.sso.length > 0;
  return (
    <>
      <Card className="space-y-5 p-5" data-testid="sign-in-authority">
        {sso ? (
          <div className="space-y-2">
            {ways.sso.map((s) => (
              <Button
                fullWidth
                key={s.key}
                isPending={busy === `sso:${s.key}`}
                onPress={() => onSso(s.key)}
              >
                <ShieldCheck aria-hidden className="size-4" />
                {ways.sso.length > 1
                  ? t("auth.realm.sso.continue", { label: s.label })
                  : t("auth.realm.authority.sso", { name })}
              </Button>
            ))}
            <p className="type-small text-muted">
              {t(
                ways.ssoOnly ? "auth.realm.authority.ssoRequired" : "auth.realm.authority.ssoNote",
                {
                  name,
                },
              )}
            </p>
          </div>
        ) : null}
        {sso && ways.passkey ? <OrDivider /> : null}
        {ways.passkey ? (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              onPasskey();
            }}
          >
            <div className="space-y-1">
              <h2 className="type-body font-semibold">
                {t("auth.realm.authority.invitedTitle", { name })}
              </h2>
              <p className="type-small text-muted">
                {t("auth.realm.authority.invitedBody", { name })}
              </p>
            </div>
            <TextField
              fullWidth
              isInvalid={Boolean(error)}
              isRequired
              name="email"
              type="email"
              value={email}
              onChange={onEmail}
            >
              <Label>{t("auth.signIn.email")}</Label>
              <Input ref={inputRef} autoComplete="username webauthn" dir="ltr" />
              <FieldError>{error}</FieldError>
            </TextField>
            {notice && !error ? (
              <p className="type-small text-muted" data-testid="sign-in-notice" role="status">
                {notice}
              </p>
            ) : null}
            <Button
              fullWidth
              isPending={busy === "passkey"}
              type="submit"
              variant={sso ? "secondary" : "primary"}
            >
              <Fingerprint aria-hidden className="size-4" />
              {t("auth.realm.authority.passkey")}
            </Button>
          </form>
        ) : null}
        {!sso && !ways.passkey ? (
          <Notice icon={CircleInfo} kind="info">
            {t("auth.realm.authority.notReady", { name })}
          </Notice>
        ) : null}
        {error && !ways.passkey ? (
          <p className="type-small text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <p className="text-center">
          <Link className="type-small" onPress={onHelp}>
            {t("auth.realm.help.link")}
          </Link>
        </p>
      </Card>
      <p className="type-small text-center text-muted">{t("auth.realm.authority.recorded")}</p>
    </>
  );
}

/**
 * Home-realm discovery found the company's single sign-on for this address (board
 * AuthRealmSignIn C): the address as a read-only field with "Change", the one accent button, then
 * "Can't sign in?" and "Use a different email" ("Use another way" too when it is not required).
 */
export function SsoStep({
  realm,
  email,
  label,
  required,
  busy,
  onContinue,
  onBack,
  onChange,
  onDifferent,
  onHelp,
  onOther,
}: {
  realm: Found;
  email: string;
  label: string;
  required: boolean;
  busy: string | null;
  onContinue: () => void;
  onBack: () => void;
  /** Back to the email field with this address in it. */
  onChange: () => void;
  /** Back to an empty email field. */
  onDifferent: () => void;
  onHelp: () => void;
  onOther: () => void;
}) {
  const t = useT();
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return (
    <StepCard testId="sign-in-sso" onBack={onBack}>
      <h2 className="type-h3">{t("auth.realm.sso.found")}</h2>
      <TextField fullWidth isReadOnly name="email" type="email" value={email}>
        <Label>{t("auth.signIn.email")}</Label>
        <InputGroup fullWidth>
          <InputGroup.Input dir="ltr" />
          <InputGroup.Suffix>
            <Button
              aria-label={t("auth.realm.sso.changeEmail")}
              size="sm"
              variant="ghost"
              onPress={onChange}
            >
              {t("auth.realm.sso.change")}
            </Button>
          </InputGroup.Suffix>
        </InputGroup>
      </TextField>
      <p className="type-small">
        {t(required ? "auth.realm.sso.only" : "auth.realm.sso.offered", {
          name: realm.name,
          label,
          domain,
        })}
      </p>
      <div className="space-y-2">
        <Button fullWidth isPending={busy === "sso"} onPress={onContinue}>
          <ShieldCheck aria-hidden className="size-4" />
          {t("auth.realm.sso.continue", { label })}
        </Button>
        <p className="type-small text-muted">{t("auth.realm.sso.how")}</p>
      </div>
      <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <Link className="type-small" onPress={onHelp}>
          {t("auth.realm.help.link")}
        </Link>
        <Link className="type-small" onPress={onDifferent}>
          {t("auth.realm.sso.differentEmail")}
        </Link>
        {required ? null : (
          <Link className="type-small" onPress={onOther}>
            {t("auth.realm.sso.other")}
          </Link>
        )}
      </p>
    </StepCard>
  );
}

/** One "Can't sign in?" situation: what happened, the way out, and an action when there is one. */
interface HelpRow {
  key: string;
  title: string;
  body: string;
  action?: { label: string; onPress?: () => void; href?: string };
}

/** "Can't sign in?": the situations that end there, each with its way out (board AuthRecovery). */
export function HelpStep({
  realm,
  ways,
  onBack,
  onFind,
  onRecover,
}: {
  realm: RealmView;
  ways: RealmWays;
  onBack: () => void;
  onFind: () => void;
  /** "I lost my phone or passkey": the member recovery request (ACA-2768); absent while off. */
  onRecover?: () => void;
}) {
  const t = useT();
  const found = realm.status === "found" ? realm : null;
  const name = found ? (found.shortName ?? found.name) : "";
  const rows: HelpRow[] = [];
  if (!ways.console) {
    rows.push(
      {
        key: "passkey",
        title: t("auth.realm.help.lostPasskeyTitle"),
        body: t("auth.realm.help.lostPasskeyOfficial", { name }),
      },
      {
        key: "sso",
        title: t("auth.realm.help.ssoTitle"),
        body: t("auth.realm.help.ssoBody"),
      },
    );
  } else {
    if (ways.emailLink)
      rows.push({
        key: "email",
        title: t("auth.realm.help.emailTitle"),
        body: t("auth.realm.help.emailBody"),
      });
    if (ways.password)
      rows.push({
        key: "password",
        title: t("auth.realm.help.passwordTitle"),
        body: t("auth.realm.help.passwordBody"),
        action: { label: t("console.passwordReset.forgotLink"), href: "/forgot-password" },
      });
    rows.push(
      {
        key: "factor",
        title: t("auth.realm.help.lostPasskeyTitle"),
        body: t("auth.realm.help.lostFactorBody"),
        ...(onRecover ? { action: { label: t("auth.recovery.start"), onPress: onRecover } } : {}),
      },
      {
        key: "changed",
        title: t("auth.realm.help.changedTitle"),
        body: t("auth.realm.help.changedBody"),
      },
    );
    if (ways.sso.length)
      rows.push({
        key: "sso",
        title: t("auth.realm.help.ssoTitle"),
        body: t("auth.realm.help.ssoBody"),
      });
    rows.push({
      key: "family",
      title: t("auth.realm.help.familyTitle"),
      body: t("auth.realm.help.familyBody"),
    });
    if (!found || found.kind === "academy")
      rows.push({
        key: "find",
        title: t("auth.realm.help.findTitle"),
        body: t("auth.realm.help.findBody"),
        action: { label: t("auth.signIn.findAcademy"), onPress: onFind },
      });
  }
  return (
    <StepCard testId="sign-in-help" onBack={onBack}>
      <div className="space-y-1">
        <h2 className="type-h3">{t("auth.realm.help.title")}</h2>
        <p className="type-small text-muted">{t("auth.realm.help.subtitle")}</p>
      </div>
      <ul className="divide-y divide-separator">
        {rows.map((r) => (
          <li className="space-y-1 py-3 first:pt-0 last:pb-0" key={r.key}>
            <p className="type-small font-semibold">{r.title}</p>
            <p className="type-small text-muted">{r.body}</p>
            {r.action ? (
              <Link
                className="type-small"
                {...(r.action.href ? { href: r.action.href } : { onPress: r.action.onPress })}
              >
                {r.action.label}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </StepCard>
  );
}
