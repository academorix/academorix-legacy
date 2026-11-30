import { isApiError, BETA_INTERESTS, type BetaAccess } from "@academorix/oversight-api";
import {
  useAnswerBetaInvitation,
  useBetaInvitation,
  useRequestBetaAccess,
} from "@academorix/oversight-api/react";
import { ArrowRightToSquare, CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  FieldError,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { AccessFrame, WithAccess } from "@/components/access-frame/access-frame";
import { FieldLabel } from "@/components/field-label/field-label";
import { ChoiceCards } from "@/components/fields/fields";
import { Loading, LoadError, PersonAvatar } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";
import { notify } from "@/components/notify/notify";

/*
 * Request access: the pages an authority uses to ask Academorix for Oversight and to accept the invitation its
 * chairman was sent, in Academorix's own look (design canvas, boards CcBetaAccess and CcBetaRequest). They are
 * neutral: the same in the demo and in production.
 *
 *   /request-access              the form an authority fills to ask for access. The server checks it field by
 *                                field and answers with a reference. (`/beta/request` still redirects here.)
 *   /request-access/invitation   accepting the invitation an authority's chairman sent. (`/beta/invitation`
 *                                still redirects here.)
 *
 * A demo build adds two links back to the demo host and says nothing was sent (the demo keeps the request on the
 * device); both are behind `isDemo`. Words about the authority, its region and its identity scheme come from the
 * host's profile.
 */

type Size = "250" | "1000" | "5000" | "20000";
const SIZES: readonly Size[] = ["250", "1000", "5000", "20000"];

/** The request form: validated by the server field by field, ending in a reference. */
export function RequestAccessScreen() {
  return <WithAccess>{(access) => <RequestForm access={access} />}</WithAccess>;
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
      <AccessFrame access={access} host="request">
        <SuccessState
          next={t("oversight.requestAccess.request.next", { minutes: n(45) })}
          links={isDemo ? [{ label: t("oversight.demo.access.seeHost"), href: "/beta" }] : []}
          title={t("oversight.requestAccess.request.thanks", { name: receipt.firstName })}
        >
          <div className="space-y-3">
            <p className="text-sm">
              {t("oversight.requestAccess.request.reply", {
                email: receipt.email,
                date: date(receipt.replyBy),
              })}
            </p>
            <p className="text-sm">
              <span className="text-muted">{t("oversight.requestAccess.request.reference")}</span>{" "}
              <span className="font-mono" dir="ltr">
                {receipt.reference}
              </span>
            </p>
            {isDemo && !receipt.sent ? <Notice title={t("oversight.demo.access.notSent")} /> : null}
          </div>
        </SuccessState>
      </AccessFrame>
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
      <FieldError>{t(`oversight.requestAccess.request.error.${key}`)}</FieldError>
    </TextField>
  );

  return (
    <AccessFrame access={access} host="request">
      <div className="space-y-2">
        <h1 className="type-page-title">{t("oversight.requestAccess.request.title")}</h1>
        <p className="text-muted">{t("oversight.requestAccess.request.who")}</p>
      </div>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <p className="text-sm text-muted">{t("oversight.requestAccess.request.reply2")}</p>
        {field("name", t("oversight.requestAccess.request.name"))}
        {field("role", t("oversight.requestAccess.request.role"))}
        {field("email", t("oversight.requestAccess.request.email"), { type: "email", ltr: true })}
        {field("authority", t("oversight.requestAccess.request.authority"))}
        <div className="space-y-1">
          <ChoiceCards
            columns={2}
            label={t("oversight.requestAccess.request.academies")}
            options={SIZES.map((s) => ({
              id: s,
              label: t("oversight.requestAccess.request.upTo", { count: n(Number(s)) }),
            }))}
            value={size}
            onChange={setSize}
          />
          {errors.includes("academies") ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.requestAccess.request.error.academies")}
            </p>
          ) : null}
        </div>
        <CheckboxGroup value={interests} onChange={setInterests}>
          <FieldLabel optional>{t("oversight.requestAccess.request.interests")}</FieldLabel>
          <div className="grid gap-2 sm:grid-cols-2">
            {BETA_INTERESTS.map((i) => (
              <Checkbox key={i} value={i}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{t(`oversight.requestAccess.request.interest.${i}`)}</Label>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
        </CheckboxGroup>
        <Button fullWidth isPending={request.isPending} size="lg" type="submit" variant="primary">
          <CircleCheck aria-hidden className="size-4" />
          {t("oversight.requestAccess.request.send")}
        </Button>
        <p className="text-xs text-muted">
          {t("oversight.requestAccess.request.privacy", { region: text(access.dataRegion) })}
        </p>
      </form>
      {isDemo ? <ActionLink href="/beta">{t("oversight.demo.access.seeHost")}</ActionLink> : null}
    </AccessFrame>
  );
}

/** Accepting the invitation an authority's chairman sent: the page the e-mail's button opens. */
export function AccessInvitationScreen() {
  return <WithAccess>{(access) => <Invitation access={access} />}</WithAccess>;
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
    <AccessFrame access={access} host="request">
      {invitation.data ? (
        (() => {
          const inv = invitation.data;
          const scheme = text(inv.idScheme);
          return (
            <>
              <div className="space-y-2">
                <h1 className="type-page-title">
                  {t("oversight.requestAccess.invite.title", {
                    authority: inv.authority.shortName,
                  })}
                </h1>
                <div className="flex items-center gap-2.5 pt-1">
                  <PersonAvatar person={inv.invitedBy} />
                  <p className="min-w-0 leading-tight">
                    <span className="block font-semibold">
                      {t("oversight.requestAccess.invite.by", { name: text(inv.invitedBy.name) })}
                    </span>
                    <span className="block text-sm text-muted">
                      {t("oversight.requestAccess.invite.byRole", {
                        role: td(`oversight.role.${inv.invitedBy.role}`, inv.invitedBy.role),
                        authority: text(inv.authority.name),
                      })}
                    </span>
                  </p>
                </div>
              </div>
              <p className="text-sm">
                {t("oversight.requestAccess.invite.as", {
                  role: td(`oversight.role.${inv.to.role}`, inv.to.role),
                  authority: inv.authority.shortName,
                  date: date(inv.endsOn),
                })}
              </p>
              {inv.status === "pending" ? (
                <>
                  <p className="text-sm text-muted">
                    {t("oversight.requestAccess.invite.how", { scheme })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      isPending={answer.isPending}
                      size="lg"
                      variant="primary"
                      onPress={() => reply(true)}
                    >
                      <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                      {t("oversight.requestAccess.invite.accept", { scheme })}
                    </Button>
                    <Button
                      isDisabled={answer.isPending}
                      size="lg"
                      variant="tertiary"
                      onPress={() => reply(false)}
                    >
                      {t("oversight.requestAccess.invite.decline")}
                    </Button>
                  </div>
                </>
              ) : (
                <Notice
                  kind={inv.status === "declined" ? "info" : "warning"}
                  title={t(`oversight.requestAccess.invite.status.${inv.status}`)}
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
    </AccessFrame>
  );
}
