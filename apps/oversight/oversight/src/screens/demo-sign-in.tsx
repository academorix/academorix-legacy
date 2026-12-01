import {
  isApiError,
  type EmailSignInResult,
  type SignInContextFound,
} from "@academorix/oversight-api";
import {
  useAskForAccess,
  useRegisterContext,
  useSignInHelp,
  useSignInRedirect,
  useStartEmailSignIn,
  useStartSignIn,
} from "@academorix/oversight-api/react";
import { ArrowRightToSquare, CircleCheck, Key, ShieldCheck } from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { PersonAvatar } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

import { SignInFrame } from "./sign-in";

/*
 * The demo's sign-in (design canvas, board CcSignIn), demo builds only: the buttons sign the sample official in,
 * and the address decides which one (the fixture stands in for the directory). A production build has no route
 * to it and does not contain it (`app.tsx` loads it behind `isDemo`); a real server signs in through
 * `AuthoritySignInScreen` (./sign-in.tsx), whose page is the Worker's `/auth/start`.
 *
 * Besides the sign-in's own states it shows the board's other two: an account the directory knows that no
 * Oversight group holds ("You don't have a role here yet"), and a directory answer that arrived too late
 * ("We couldn't sign you in", with the reference to give the help desk).
 */

type Panel =
  | { kind: "start" }
  | {
      kind: "noRole";
      account: string;
      administrators: Extract<EmailSignInResult, { outcome: "no_role" }>["administrators"];
    }
  | { kind: "failed"; reference: string | null };

/**
 * The authority's areas as dots with their names: the brand panel's own picture of its country. The
 * sign-in context holds no geography (presentation-safe fields only), so the picture is drawn from
 * the public register's own facts, and not at all until they arrive.
 */
function AreaDots() {
  const { text } = useI18n();
  const areas = useRegisterContext().data?.profile.areas;
  const dots = useMemo(() => {
    if (!areas?.length) return [];
    const level = Math.max(...areas.map((a) => a.level));
    const shown = areas.filter((a) => a.level === level).slice(0, 10);
    const lngs = shown.map((a) => a.centre[0]);
    const lats = shown.map((a) => a.centre[1]);
    const [w, e] = [Math.min(...lngs), Math.max(...lngs)];
    const [south, north] = [Math.min(...lats), Math.max(...lats)];
    // A degree of longitude is shorter away from the equator: keep the picture's proportions.
    const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
    const spanX = Math.max((e - w) * k, 0.01);
    const spanY = Math.max(north - south, 0.01);
    const scale = Math.min(140 / spanX, 80 / spanY);
    return shown.map((a) => ({
      id: a.id,
      name: text(a.name),
      x: 110 + (a.centre[0] - (w + e) / 2) * k * scale,
      y: 60 - (a.centre[1] - (south + north) / 2) * scale,
    }));
  }, [areas, text]);
  if (!dots.length) return null;
  return (
    <div aria-hidden className="w-full max-w-sm opacity-80" dir="ltr">
      <svg className="h-auto w-full" viewBox="0 0 220 120">
        {dots.map((d) => (
          <g key={d.id}>
            <circle cx={d.x} cy={d.y} fill="currentColor" r={2.5} />
            <text
              fill="currentColor"
              fontSize={7}
              textAnchor={d.x > 150 ? "end" : "start"}
              x={d.x + (d.x > 150 ? -5 : 5)}
              y={d.y + 2.5}
            >
              {d.name}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function SignInScreen({ context }: { context: SignInContextFound }) {
  const { t, text, td } = useI18n();
  const start = useStartSignIn();
  const redirect = useSignInRedirect();
  const startEmail = useStartEmailSignIn();
  const askForAccess = useAskForAccess();
  const help = useSignInHelp();
  const { realm, methods } = context;
  const authority = { shortName: realm.shortName, name: realm.name };
  const product = t("oversight.shell.product", { authority: authority.shortName });
  const [email, setEmail] = useState("");
  const [panel, setPanel] = useState<Panel>({ kind: "start" });
  const [emailError, setEmailError] = useState<"email" | "directory" | "passkey" | null>(null);
  const [asked, setAsked] = useState(false);

  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  const ownDomain = Boolean(domain) && (help.data?.domains ?? []).includes(domain);

  const signIn = (method: string) => {
    setPanel({ kind: "start" });
    // A real server: the sign-in is the identity provider's, on the Academorix sign-in host. The page
    // only redirects there with the host, a state and the PKCE challenge (spec 7.8.2).
    if (redirect) {
      const there = redirect({
        host: window.location.host,
        returnTo: `${window.location.pathname}${window.location.search}`,
      });
      window.location.assign(there.url);
      return;
    }
    start.mutate(
      { method },
      {
        onSuccess: ({ redirectUrl }) => {
          // A real server sends the official to the authority's sign-in page.
          if (redirectUrl) window.location.assign(redirectUrl);
        },
        onError: () => setPanel({ kind: "failed", reference: null }),
      },
    );
  };

  const withAddress = (method: "directory" | "passkey") => {
    setEmailError(null);
    startEmail.mutate(
      { email, method },
      {
        onSuccess: (result) => {
          if (result.outcome === "no_role") {
            setAsked(false);
            setPanel({
              kind: "noRole",
              account: result.account,
              administrators: result.administrators,
            });
          } else if (result.outcome === "expired")
            setPanel({ kind: "failed", reference: result.reference });
        },
        onError: (error) => {
          if (isApiError(error, "invalid_argument"))
            setEmailError(error.reason === "not_directory" ? "directory" : "email");
          else if (isApiError(error, "not_found")) setEmailError("passkey");
          else setPanel({ kind: "failed", reference: null });
        },
      },
    );
  };

  return (
    <SignInFrame aside={<AreaDots />} context={context}>
      {panel.kind === "noRole" ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.noRole.title")}</h1>
            <p className="text-muted">
              {t("oversight.signIn.noRole.body", {
                authority: authority.shortName,
                account: panel.account,
              })}
            </p>
          </div>
          <section aria-labelledby="sign-in-admins" className="space-y-2">
            <h2 className="text-sm font-semibold" id="sign-in-admins">
              {t("oversight.signIn.noRole.ask")}
            </h2>
            <ul className="space-y-2">
              {panel.administrators.map((a) => (
                <li key={a.id} className="flex items-center gap-2.5">
                  <PersonAvatar person={a} size="sm" />
                  <p className="min-w-0 text-sm leading-tight">
                    <span className="block font-medium">{text(a.name)}</span>
                    <span className="block text-muted">
                      {td(`oversight.role.${a.role}`, a.role)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </section>
          {asked ? (
            <Notice kind="success" title={t("oversight.signIn.noRole.asked")} />
          ) : (
            <Button
              fullWidth
              isPending={askForAccess.isPending}
              size="lg"
              variant="primary"
              onPress={() =>
                askForAccess.mutate(
                  { email: panel.account },
                  {
                    onSuccess: () => setAsked(true),
                    onError: () => notify.error(t("oversight.signIn.failed.body")),
                  },
                )
              }
            >
              <CircleCheck aria-hidden className="size-4" />
              {t("oversight.signIn.noRole.request")}
            </Button>
          )}
          <p className="text-sm text-muted">{t("oversight.signIn.noRole.what")}</p>
          <Button
            fullWidth
            size="lg"
            variant="tertiary"
            onPress={() => {
              setPanel({ kind: "start" });
              setEmail("");
            }}
          >
            {t("oversight.signIn.noRole.other")}
          </Button>
        </div>
      ) : panel.kind === "failed" ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.failed.title")}</h1>
            <p className="text-muted">
              {panel.reference
                ? t("oversight.signIn.failed.expired", { authority: authority.shortName })
                : t("oversight.signIn.failed.body")}
            </p>
            {panel.reference ? (
              <p className="text-sm text-muted">{t("oversight.signIn.failed.why")}</p>
            ) : null}
          </div>
          {panel.reference ? (
            <div className="space-y-1 rounded-surface bg-surface-secondary p-3">
              <p className="text-xs text-muted">{t("oversight.signIn.failed.reference")}</p>
              <p className="font-mono text-sm" dir="ltr">
                {panel.reference}
              </p>
              <p className="pt-1 text-xs text-muted">
                {t("oversight.signIn.failed.helpdesk", { authority: authority.shortName })}
              </p>
            </div>
          ) : null}
          <Button fullWidth size="lg" variant="primary" onPress={() => setPanel({ kind: "start" })}>
            {t("oversight.signIn.failed.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.title", { product })}</h1>
            <p className="text-muted">
              {t("oversight.signIn.who", { authority: authority.shortName })}
            </p>
          </div>

          <div className={ownDomain ? "hidden" : "space-y-3"}>
            {methods.sso.map((method, i) => (
              <Button
                key={method.key}
                fullWidth
                isPending={start.isPending}
                size="lg"
                variant={i === 0 ? "primary" : "secondary"}
                onPress={() => signIn(method.key)}
              >
                <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("oversight.signIn.continueWith", { method: text(method.label) })}
              </Button>
            ))}
            <p className="text-sm text-muted">
              {t("oversight.signIn.how", { authority: authority.shortName })}
            </p>
          </div>

          <section aria-labelledby="sign-in-outside" className="space-y-3">
            <h2 className="text-sm font-semibold" id="sign-in-outside">
              {ownDomain
                ? t("oversight.signIn.own.title", { authority: authority.shortName })
                : t("oversight.signIn.outside.title", { authority: authority.shortName })}
            </h2>
            <TextField
              className="w-full"
              isInvalid={emailError !== null}
              type="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                setEmailError(null);
              }}
            >
              <Label>{t("oversight.signIn.email.label")}</Label>
              <Input
                className="text-base sm:text-sm"
                dir="ltr"
                placeholder={t("oversight.signIn.email.placeholder")}
              />
              {ownDomain ? (
                <Description>
                  {t("oversight.signIn.own.body", {
                    domain,
                    authority: authority.shortName,
                  })}
                </Description>
              ) : null}
              <FieldError>
                {emailError
                  ? t(`oversight.signIn.error.${emailError}`, {
                      authority: authority.shortName,
                    })
                  : ""}
              </FieldError>
            </TextField>
            {ownDomain ? (
              <div className="space-y-2">
                <Button
                  fullWidth
                  isPending={startEmail.isPending}
                  size="lg"
                  variant="primary"
                  onPress={() => withAddress("directory")}
                >
                  <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("oversight.signIn.continueWith", {
                    method: methods.sso[0] ? text(methods.sso[0].label) : "",
                  })}
                </Button>
                <Button fullWidth size="lg" variant="tertiary" onPress={() => setEmail("")}>
                  {t("oversight.signIn.own.other")}
                </Button>
                <p className="text-xs text-muted">
                  {t("oversight.signIn.own.admin", { authority: authority.shortName })}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Button
                  fullWidth
                  isDisabled={email.trim() === ""}
                  isPending={startEmail.isPending}
                  size="lg"
                  variant="secondary"
                  onPress={() => withAddress("passkey")}
                >
                  <Key aria-hidden className="size-4" />
                  {t("oversight.signIn.passkey")}
                </Button>
                <p className="text-sm text-muted">
                  {t("oversight.signIn.passkey.help", { authority: authority.shortName })}
                </p>
              </div>
            )}
            {help.data ? (
              <ActionLink href="/portal">
                {t("oversight.signIn.owners", { scheme: text(help.data.ownerIdScheme) })}
              </ActionLink>
            ) : null}
          </section>

          <p className="flex items-start gap-2 text-sm text-muted">
            <ShieldCheck aria-hidden className="mt-1 size-4 shrink-0" />
            {t("oversight.signIn.recorded")}
          </p>
          <Notice kind="info" title={t("oversight.demo.signInNote")} />
        </>
      )}
    </SignInFrame>
  );
}
