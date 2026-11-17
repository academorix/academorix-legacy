import { isApiError, BETA_INTERESTS, type BetaAccess } from "@academorix/oversight-api";
import {
  useAnswerBetaInvitation,
  useBetaAccess,
  useBetaInvitation,
  useRedeemBetaCode,
  useRequestBetaAccess,
} from "@academorix/oversight-api/react";
import { ArrowRightToSquare, CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Description,
  FieldError,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { BetaFrame } from "@/components/beta-frame";
import { BetaStrip } from "@/components/beta-strip";
import { CodeField, type CodeState } from "@/components/code-field";
import { FieldLabel } from "@/components/field-label";
import { ChoiceCards } from "@/components/fields";
import { Loading, LoadError, PersonAvatar } from "@/components/kit";
import { Notice } from "@/components/notice";
import { ActionLink } from "@/components/pressable";
import { SuccessState } from "@/components/success-state";
import { codeCells, withSeparators } from "@/lib/code";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * The beta's own pages, in Academorix's look (design canvas, boards CcBetaAccess and
 * CcBetaRequest):
 *
 *   /beta              the demo host: the invitation code opens the demo as one of four sample
 *                      officials. The gate is a demo flag, off until the demo menu switches it on
 *                      (the Gate shows this page in place of the sign-in while it is locked).
 *   /beta/request      the form an authority fills to ask for the beta. Nothing is sent: it ends in
 *                      a reference and says so.
 *   /beta/invitation   accepting the invitation an authority's chairman sent.
 *
 * Words about the authority, its region and its identity scheme come from the host's profile.
 */

function Loaded({ children }: { children: (access: BetaAccess) => ReactNode }) {
  const access = useBetaAccess();
  if (access.data) return <>{children(access.data)}</>;
  return (
    <div className="flex min-h-screen flex-col">
      <BetaStrip />
      <div className="mx-auto w-full max-w-xl flex-1 px-6 py-16">
        {access.isError ? (
          <LoadError error={access.error} onRetry={() => void access.refetch()} />
        ) : (
          <Loading rows={4} />
        )}
      </div>
    </div>
  );
}

/** The demo host: open the demo with the invitation's code, as one sample official. */
export function BetaAccessScreen() {
  return <Loaded>{(access) => <DemoHost access={access} />}</Loaded>;
}

function DemoHost({ access }: { access: BetaAccess }) {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const redeem = useRedeemBetaCode();
  const navigate = useNavigate();
  const [officialId, setOfficialId] = useState<string>(access.officials[0]?.id ?? "");
  const [cells, setCells] = useState(codeCells(access.demo.codeMask));
  const [codeState, setCodeState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const chosen = access.officials.find((o) => o.id === officialId) ?? access.officials[0];

  const open = () => {
    setCodeState("idle");
    redeem.mutate(
      { code: withSeparators(access.demo.codeMask, cells), officialId },
      {
        onSuccess: () => {
          // The cells lift one after the other, then the demo opens (at once under reduced motion).
          setCodeState("success");
          const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.setTimeout(() => void navigate("/"), still ? 0 : 900);
        },
        onError: (error) => {
          if (isApiError(error, "permission_denied")) {
            setCodeState("wrong");
            setAttempt((n) => n + 1);
          } else notify.error(t("oversight.state.error.title"));
        },
      },
    );
  };

  return (
    <BetaFrame access={access} host="demo">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-muted">
          {t("oversight.beta.demo.kicker", { resets: access.demo.resetsAt })}
        </p>
        <h1 className="type-page-title">{t("oversight.beta.demo.title")}</h1>
        <p className="text-muted">
          {t("oversight.beta.demo.body", { count: access.demo.academies })}
        </p>
      </div>

      <ChoiceCards
        label={t("oversight.beta.demo.seeAs")}
        options={access.officials.map((o) => ({
          id: o.id,
          label: t("oversight.beta.demo.official", {
            name: text(o.name),
            role: td(`oversight.role.${o.role}`, o.role),
          }),
          description: td(`oversight.beta.demo.reach.${o.role}`, ""),
        }))}
        value={officialId}
        onChange={setOfficialId}
      />

      <CodeField
        attempt={attempt}
        description={t("oversight.beta.demo.codeHint", { date: date(access.demo.validTo) })}
        errorMessage={t("oversight.beta.demo.codeRefused")}
        format={access.demo.codeMask}
        label={t("oversight.beta.demo.code")}
        state={codeState}
        value={cells}
        onChange={(next) => {
          setCells(next);
          setCodeState("idle");
        }}
      />

      <Button fullWidth isPending={redeem.isPending} size="lg" variant="primary" onPress={open}>
        <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("oversight.beta.demo.open", { name: chosen ? text(chosen.name) : "" })}
      </Button>

      <section
        aria-labelledby="beta-no-access"
        className="space-y-1 border-t border-separator pt-4"
      >
        <h2 className="text-sm font-semibold" id="beta-no-access">
          {t("oversight.beta.demo.notYet")}
        </h2>
        <p className="text-sm text-muted">{t("oversight.beta.demo.notYetBody")}</p>
        <ActionLink href="/beta/request">{t("oversight.beta.request.link")}</ActionLink>
      </section>
      <Notice title={t("oversight.beta.demo.sample", { resets: access.demo.resetsAt })} />
    </BetaFrame>
  );
}

type Size = "250" | "1000" | "5000" | "20000";
const SIZES: readonly Size[] = ["250", "1000", "5000", "20000"];

/** The request form: validated by the server field by field, ending in a reference. */
export function BetaRequestScreen() {
  return <Loaded>{(access) => <RequestForm access={access} />}</Loaded>;
}

function RequestForm({ access }: { access: BetaAccess }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const request = useRequestBetaAccess();
  const [form, setForm] = useState({ name: "", role: "", email: "", authority: "" });
  const [size, setSize] = useState<Size | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [errors, setErrors] = useState<readonly string[]>([]);

  const set = (key: keyof typeof form) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => e.filter((x) => x !== key));
  };

  const send = () => {
    setErrors([]);
    request.mutate(
      {
        ...form,
        academies: (size ?? "") as Size,
        interests: interests as (typeof BETA_INTERESTS)[number][],
      },
      {
        onError: (error) => {
          if (isApiError(error, "invalid_argument") && error.details.length)
            setErrors(error.details.map((d) => d.field));
          else notify.error(t("oversight.state.error.title"));
        },
      },
    );
  };

  const receipt = request.data;
  if (receipt)
    return (
      <BetaFrame access={access} host="beta">
        <SuccessState
          next={t("oversight.beta.request.next", { minutes: n(45) })}
          links={[{ label: t("oversight.beta.request.seeDemo"), href: "/beta" }]}
          title={t("oversight.beta.request.thanks", { name: receipt.firstName })}
        >
          <div className="space-y-3">
            <p className="text-sm">
              {t("oversight.beta.request.reply", {
                email: receipt.email,
                date: date(receipt.replyBy),
              })}
            </p>
            <p className="text-sm">
              <span className="text-muted">{t("oversight.beta.request.reference")}</span>{" "}
              <span className="font-mono" dir="ltr">
                {receipt.reference}
              </span>
            </p>
            {!receipt.sent ? <Notice title={t("oversight.beta.request.notSent")} /> : null}
          </div>
        </SuccessState>
      </BetaFrame>
    );

  const field = (
    key: keyof typeof form,
    label: string,
    options: { type?: "email"; ltr?: boolean } = {},
  ) => (
    <TextField
      isRequired
      className="w-full"
      isInvalid={errors.includes(key)}
      type={options.type}
      value={form[key]}
      onChange={set(key)}
    >
      <Label>{label}</Label>
      <Input className="text-base sm:text-sm" dir={options.ltr ? "ltr" : undefined} />
      <FieldError>{t(`oversight.beta.request.error.${key}`)}</FieldError>
    </TextField>
  );

  return (
    <BetaFrame access={access} host="beta">
      <div className="space-y-2">
        <h1 className="type-page-title">{t("oversight.beta.request.title")}</h1>
        <p className="text-muted">{t("oversight.beta.request.who")}</p>
      </div>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <p className="text-sm text-muted">{t("oversight.beta.request.reply2")}</p>
        {field("name", t("oversight.beta.request.name"))}
        {field("role", t("oversight.beta.request.role"))}
        {field("email", t("oversight.beta.request.email"), { type: "email", ltr: true })}
        {field("authority", t("oversight.beta.request.authority"))}
        <div className="space-y-1">
          <ChoiceCards
            columns={2}
            label={t("oversight.beta.request.academies")}
            options={SIZES.map((s) => ({
              id: s,
              label: t("oversight.beta.request.upTo", { count: n(Number(s)) }),
            }))}
            value={size}
            onChange={setSize}
          />
          {errors.includes("academies") ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.beta.request.error.academies")}
            </p>
          ) : null}
        </div>
        <CheckboxGroup value={interests} onChange={setInterests}>
          <FieldLabel optional>{t("oversight.beta.request.interests")}</FieldLabel>
          <div className="grid gap-2 sm:grid-cols-2">
            {BETA_INTERESTS.map((i) => (
              <Checkbox key={i} value={i}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{t(`oversight.beta.request.interest.${i}`)}</Label>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
        </CheckboxGroup>
        <Button fullWidth isPending={request.isPending} size="lg" type="submit" variant="primary">
          <CircleCheck aria-hidden className="size-4" />
          {t("oversight.beta.request.send")}
        </Button>
        <p className="text-xs text-muted">
          {t("oversight.beta.request.privacy", { region: text(access.dataRegion) })}
        </p>
      </form>
      <ActionLink href="/beta">{t("oversight.beta.request.seeDemo")}</ActionLink>
    </BetaFrame>
  );
}

/** Accepting the invitation an authority's chairman sent: the page the e-mail's button opens. */
export function BetaInvitationScreen() {
  return <Loaded>{(access) => <Invitation access={access} />}</Loaded>;
}

function Invitation({ access }: { access: BetaAccess }) {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const invitation = useBetaInvitation();
  const answer = useAnswerBetaInvitation();
  const navigate = useNavigate();

  const reply = (accept: boolean) =>
    answer.mutate(
      { accept },
      {
        onSuccess: () => {
          if (accept) void navigate("/");
        },
        onError: () => notify.error(t("oversight.state.error.title")),
      },
    );

  return (
    <BetaFrame access={access} host="beta">
      {invitation.data ? (
        (() => {
          const inv = invitation.data;
          const scheme = text(inv.idScheme);
          return (
            <>
              <div className="space-y-2">
                <h1 className="type-page-title">
                  {t("oversight.beta.invite.title", { authority: inv.authority.shortName })}
                </h1>
                <div className="flex items-center gap-2.5 pt-1">
                  <PersonAvatar person={inv.invitedBy} />
                  <p className="min-w-0 leading-tight">
                    <span className="block font-semibold">
                      {t("oversight.beta.invite.by", { name: text(inv.invitedBy.name) })}
                    </span>
                    <span className="block text-sm text-muted">
                      {t("oversight.beta.invite.byRole", {
                        role: td(`oversight.role.${inv.invitedBy.role}`, inv.invitedBy.role),
                        authority: text(inv.authority.name),
                      })}
                    </span>
                  </p>
                </div>
              </div>
              <p className="text-sm">
                {t("oversight.beta.invite.as", {
                  role: td(`oversight.role.${inv.to.role}`, inv.to.role),
                  authority: inv.authority.shortName,
                  date: date(inv.endsOn),
                })}
              </p>
              {inv.status === "pending" ? (
                <>
                  <p className="text-sm text-muted">{t("oversight.beta.invite.how", { scheme })}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      isPending={answer.isPending}
                      size="lg"
                      variant="primary"
                      onPress={() => reply(true)}
                    >
                      <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                      {t("oversight.beta.invite.accept", { scheme })}
                    </Button>
                    <Button
                      isDisabled={answer.isPending}
                      size="lg"
                      variant="tertiary"
                      onPress={() => reply(false)}
                    >
                      {t("oversight.beta.invite.decline")}
                    </Button>
                  </div>
                </>
              ) : (
                <Notice
                  kind={inv.status === "declined" ? "info" : "warning"}
                  title={t(`oversight.beta.invite.status.${inv.status}`)}
                />
              )}
            </>
          );
        })()
      ) : invitation.isError ? (
        <LoadError error={invitation.error} onRetry={() => void invitation.refetch()} />
      ) : (
        <Loading rows={4} />
      )}
    </BetaFrame>
  );
}
