import { avatarRoleForAny } from "@academorix/domain";
import { useDemoAccounts } from "@academorix/api/react";
import { isPasskeyCeremonyFailure, type LookupResult } from "@academorix/identity";
import { LOGO_TILE, logoForMode, ownLogos } from "@academorix/theming";
import * as Haptics from "@/src/functions/haptics.function";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, LinkButton, ListGroup, Spinner } from "heroui-native";
import { ChevronLeft, KeyRound, Mail } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { AuthFrame, useAuthLayout } from "@/src/components/auth/auth-frame";
import { CreateAcademy } from "@/src/components/auth/create-academy";
import { AuthOfflineNotice } from "@/src/components/auth/offline-notice";
import { SocialButtons } from "@/src/components/auth/social-buttons";
import { TipLine } from "@/src/components/auth/tip-line";
import { TwoFactorStep } from "@/src/components/auth/two-factor-step";
import { PoweredBy } from "@/src/components/appearance/branding";
import { Wordmark } from "@/src/components/brand/wordmark";
import { SpeedBar } from "@/src/components/brand/speed-bar";
import { Avatar } from "@/src/components/ui/avatar";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { NavRow } from "@/src/components/ui/nav-row";
import { PasswordField } from "@/src/components/ui/password-field";
import { Rise } from "@/src/components/ui/rise";
import { Eyebrow } from "@/src/components/ui/typography";
import {
  academyLogoFor,
  academyLogoTile as logoTileFor,
} from "@/src/functions/academy-address.function";
import { useAcademyHint } from "@/src/components/auth/academy-hint";
import {
  authErrorKey,
  looksLikeEmail,
  signInNotice,
  type AuthMethodTried,
} from "@/src/functions/auth-errors.function";
import { identity } from "@/src/functions/identity.function";
import { LTR_INPUT, useT } from "@/src/components/i18n/i18n";
import { APP_CALLBACK, MAGIC_LINK_CALLBACK } from "@/src/functions/magic-link.function";
import { passkeysSupported } from "@/src/functions/passkey.function";
import { reportPasskeyFailure } from "@/src/functions/passkey-report.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSession } from "@/src/components/session/session";
import type { SocialToken } from "@/src/functions/social-sign-in.function";
import { useAppTheme } from "@/src/components/theme-runtime/theme-runtime";
import { FormField } from "@/src/components/ui/form-field";

/**
 * Sign-in, email first (spec 044 + the 1.0 auth rebuild), in the app's Auth Frame:
 *
 *   email    the address (iOS Password AutoFill reads `username`), "Sign in with a passkey"
 *            (discoverable — no address needed) and Continue with Apple / Google;
 *   methods  what the server offers for the address — password, an emailed link, a passkey.
 *            Identity's lookup answers the same for every address, so nothing here says whether
 *            an account exists; a wrong password and an unknown address read the same too;
 *   sent     "check your inbox": the link opens this app (universal link) and signs it in;
 *   code     the two-step code, when the account has it on.
 *
 * Errors come from the server's codes, worded from the catalog, under the field; haptics mark
 * success and failure. In local development the dev seed's accounts are listed under the form.
 *
 * The look (mobile revamp B2, `MobileArrivalSignIn` frames 7, 8 and 16): the accent tone pool behind
 * the top (in `AuthFrame`), the header, the tip and the form arriving in order once (`Rise`), the
 * offline notice while there is no connection, the errors under the field as before. Only the
 * presentation changed: what each step sends, and when, is exactly as it was.
 */
type Step = "email" | "methods" | "sent";

export default function SignIn() {
  const { signIn, signInWith } = useSession();
  const t = useT();
  const params = useLocalSearchParams<{ academy?: string; email?: string; error?: string }>();
  // "Find my academy" hands over the slug it resolved; the server re-resolves it (a hint only).
  const found = useAcademyHint(params.academy).academy;
  const { output } = useAppTheme();
  const demo = useDemoAccounts();
  const demoAccounts = (demo.data ?? []).filter((a) => a.personas.length > 0);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    params.error === "link_expired" ? t("mobile.auth.error.linkExpired") : null,
  );
  // A cancelled passkey sheet's one neutral line (muted, never red, no error name).
  const [notice, setNotice] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);
  const { split } = useAuthLayout();
  const passkeys = passkeysSupported();

  // Errors are announced as they appear (the field also turns invalid).
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  // The neutral line too (iOS has no live region): the person hears why nothing happened.
  useEffect(() => {
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  const fail = (e: unknown, method: AuthMethodTried) => {
    // Every passkey failure is reported value-free (ACA-2765), a closed sheet too.
    if (method === "passkey" && isPasskeyCeremonyFailure(e)) reportPasskeyFailure(e, "sign_in");
    // A closed passkey sheet is not an error (ui.md 5g.8): back to the email field, the address
    // kept, with one neutral line under it, from the email step and the methods step alike (the
    // console's `passkeyCancelled()`).
    const neutral = signInNotice(e, method);
    if (neutral) {
      setStep("email");
      return setNotice(t(neutral));
    }
    const key = authErrorKey(e, method);
    if (!key) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(t(key));
  };

  /** Runs one sign-in step; the session swaps the stack to the signed-in app on success. */
  const attempt = async (
    id: string,
    method: AuthMethodTried,
    run: () => Promise<"signed_in" | "two_factor">,
  ) => {
    setError(null);
    setNotice(null);
    setPending(id);
    try {
      const r = await run();
      if (r === "two_factor") {
        setPassword("");
        setTwoFactor(true);
      } else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      fail(e, method);
    } finally {
      setPending(null);
    }
  };

  const toMethods = async (address = email) => {
    const value = address.trim();
    setNotice(null);
    if (!looksLikeEmail(value)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return setError(t("mobile.auth.error.email"));
    }
    setError(null);
    setPending("lookup");
    try {
      setLookup(await identity.lookup(value));
      setEmail(value);
      setStep("methods");
      void Haptics.selectionAsync();
    } catch (e) {
      fail(e, "lookup");
    } finally {
      setPending(null);
    }
  };

  const sendLink = async () => {
    setError(null);
    setNotice(null);
    setPending("magic");
    try {
      await identity.requestMagicLink({ email: email.trim(), callbackURL: MAGIC_LINK_CALLBACK });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep("sent");
    } catch (e) {
      fail(e, "magic_link");
    } finally {
      setPending(null);
    }
  };

  const passkey = () =>
    attempt("passkey", "passkey", () => signInWith("passkey", () => identity.signInPasskey()));

  const social = (token: SocialToken) =>
    attempt(token.provider, "social", () =>
      signInWith("social", () =>
        identity.signInSocial({
          provider: token.provider,
          callbackURL: APP_CALLBACK,
          idToken: token.idToken,
        }),
      ),
    );

  if (twoFactor) return <TwoFactorStep onBack={() => setTwoFactor(false)} />;

  const methods = lookup?.methods ?? [];
  const workspace = lookup?.workspaces.length === 1 ? lookup.workspaces[0] : null;
  // The neutral line sits under the email field, the way back in.
  const noticeLine = notice ? (
    <Text
      testID="signIn.notice"
      className="font-body text-sm text-muted"
      role="status"
      accessibilityLiveRegion="polite"
    >
      {notice}
    </Text>
  ) : null;

  return (
    <AuthFrame held={touched}>
      <Rise index={0}>
        <Hero
          academyLogo={workspace ? workspace.logoUrl : academyLogoFor(found, output.mode)}
          academyLogoTile={workspace ? null : logoTileFor(found, output.mode)}
          academyName={workspace?.name ?? found?.name ?? null}
        />
      </Rise>
      <AuthOfflineNotice />
      {split || step !== "email" ? null : (
        <Rise index={1}>
          <TipLine stopped={touched} />
        </Rise>
      )}

      {step === "email" ? (
        <Rise key="email" index={2} className="gap-3" testID="signIn.screen">
          <FormField
            label={t("mobile.auth.email")}
            labelClassName="font-body-semibold"
            kind="email"
            error={error}
            testID="signIn.email"
            value={email}
            onChangeText={(v) => {
              setError(null);
              setNotice(null);
              setEmail(v);
            }}
            placeholder="you@example.com" // i18n-ignore: example address, not copy
            inputClassName="font-body"
            inputProps={{
              onFocus: () => setTouched(true),
              autoCorrect: false,
              // `username` lets iOS offer the saved Academorix login (webcredentials domain).
              autoComplete: "username",
              textContentType: "username",
              returnKeyType: "next",
              onSubmitEditing: () => void toMethods(),
            }}
          />
          {noticeLine}
          <Button
            testID="signIn.continue"
            size="lg"
            isDisabled={!email.trim() || !!pending}
            onPress={() => void toMethods()}
          >
            {pending === "lookup" ? (
              <ButtonSpinner />
            ) : (
              <Button.Label className="font-body-semibold">
                {t("mobile.auth.continue")}
              </Button.Label>
            )}
          </Button>
          {passkeys ? (
            <Button
              testID="signIn.passkey"
              size="lg"
              variant="secondary"
              isDisabled={!!pending}
              onPress={() => void passkey()}
            >
              {pending === "passkey" ? <ButtonSpinner /> : <Icon as={KeyRound} size={18} />}
              <Button.Label className="font-body-semibold">{t("mobile.auth.passkey")}</Button.Label>
            </Button>
          ) : null}
          <Button
            testID="signIn.phone"
            size="lg"
            variant="secondary"
            isDisabled={!!pending}
            onPress={() => router.push("/phone-sign-in")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.auth.phone.button")}
            </Button.Label>
          </Button>
          <OrRule />
          <SocialButtons disabled={!!pending} onToken={social} onError={(e) => fail(e, "social")} />
          <CreateAcademy layout="signIn" testID="signIn.createAcademy" />
        </Rise>
      ) : step === "methods" ? (
        <Rise key="methods" index={0} className="gap-3" testID="signIn.methods">
          <EmailChip
            email={email}
            onChange={() => {
              setNotice(null);
              setStep("email");
            }}
          />
          {methods.includes("password") ? (
            <>
              <PasswordField
                testID="signIn.password"
                label={t("mobile.auth.password")}
                value={password}
                isInvalid={!!error}
                onChangeText={(v) => {
                  setTouched(true);
                  setError(null);
                  setPassword(v);
                }}
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={() =>
                  password && void attempt("password", "password", () => signIn(email, password))
                }
              >
                {error ? <FieldError>{error}</FieldError> : null}
              </PasswordField>
              {/* The reset link is emailed; it opens the console's reset page in the browser. */}
              <LinkButton
                size="sm"
                testID="signIn.forgotPassword"
                accessibilityLabel={t("mobile.forgotPassword.link")}
                accessibilityHint={t("mobile.forgotPassword.linkHint")}
                className="h-auto min-h-11 self-end px-0"
                hitSlop={8}
                onPress={() =>
                  router.push({ pathname: "/forgot-password", params: { email: email.trim() } })
                }
              >
                <LinkButton.Label className="font-body-semibold text-sm text-link">
                  {t("mobile.forgotPassword.link")}
                </LinkButton.Label>
              </LinkButton>
              <Button
                testID="signIn.submit"
                size="lg"
                isDisabled={!password || !!pending}
                onPress={() => void attempt("password", "password", () => signIn(email, password))}
              >
                {pending === "password" ? (
                  <ButtonSpinner />
                ) : (
                  <Button.Label className="font-body-semibold">
                    {t("mobile.auth.signIn")}
                  </Button.Label>
                )}
              </Button>
            </>
          ) : error ? (
            <Text className="font-body text-sm text-danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          {methods.includes("magic_link") ? (
            <Button
              testID="signIn.magicLink"
              size="lg"
              variant="secondary"
              isDisabled={!!pending}
              onPress={() => void sendLink()}
            >
              {pending === "magic" ? <ButtonSpinner /> : <Icon as={Mail} size={18} />}
              <Button.Label className="font-body-semibold">
                {t("mobile.auth.magicLink")}
              </Button.Label>
            </Button>
          ) : null}
          {methods.includes("passkey") && passkeys ? (
            <Button
              testID="signIn.methods.passkey"
              size="lg"
              variant="secondary"
              isDisabled={!!pending}
              onPress={() => void passkey()}
            >
              {pending === "passkey" ? <ButtonSpinner /> : <Icon as={KeyRound} size={18} />}
              <Button.Label className="font-body-semibold">{t("mobile.auth.passkey")}</Button.Label>
            </Button>
          ) : null}
        </Rise>
      ) : (
        <MagicLinkSent
          email={email}
          resending={pending === "magic"}
          error={error}
          onResend={() => void sendLink()}
          onBack={() => setStep("methods")}
        />
      )}

      {step === "email" && demoAccounts.length > 0 ? (
        <View className="gap-3">
          <Eyebrow>{t("mobile.auth.devSeed.title")}</Eyebrow>
          <ListGroup className="rounded-md">
            {demoAccounts.map((a) => {
              const [first = "", last = ""] = a.name.split(" ");
              return (
                <NavRow
                  key={a.email}
                  testID={`signIn.account.${a.email.split("@")[0]}`}
                  disabled={!!pending}
                  title={`${a.name} · ${a.personas.map((p) => t(PERSONAS[p].labelKey)).join(" + ")}`}
                  description={a.description}
                  accessibilityLabel={t("mobile.auth.devSeed.useEmail", {
                    name: a.name,
                    personas: a.personas
                      .map((p) => t(PERSONAS[p].labelKey))
                      .reduce((acc, label) => t("mobile.auth.devSeed.and", { a: acc, b: label })),
                  })}
                  onPress={() => {
                    setEmail(a.email);
                    void toMethods(a.email);
                  }}
                  leading={
                    <Avatar role={avatarRoleForAny(a.personas)} firstName={first} lastName={last} />
                  }
                  suffix={
                    pending === "lookup" && email === a.email ? <Spinner size="sm" /> : undefined
                  }
                />
              );
            })}
          </ListGroup>
        </View>
      ) : null}
      {/* Spec 043, 4.2 — the last academy's brand is active: the platform stays visible. */}
      <PoweredBy />
    </AuthFrame>
  );
}

/**
 * Brand header. Before an academy is known: the wordmark, then the headline with the speed bar
 * leading it. Once it is (the last academy's theme on this device, the academy "Find my academy"
 * resolved, or the one workspace the lookup named), its logo leads instead and the platform mark
 * moves to "Powered by" below.
 */
function Hero({
  academyLogo,
  academyName,
  academyLogoTile: borrowedTile,
}: {
  academyLogo: string | null;
  academyName: string | null;
  /** #16: the tile a borrowed logo needs, or null. */
  academyLogoTile?: string | null;
}) {
  const t = useT();
  const { output } = useAppTheme();
  const own = ownLogos(output.logo);
  const themedPick = logoForMode(own, output.mode === "light" ? "light" : "dark");
  const themed = themedPick.logo?.startsWith("https://") ? themedPick.logo : null;
  const logo = academyLogo?.startsWith("https://") ? academyLogo : themed;
  const tile = logo === academyLogo ? borrowedTile : themedPick.tile && LOGO_TILE[themedPick.tile];
  return (
    <View className="gap-5 pt-2">
      {logo ? (
        <Image
          source={{ uri: logo }}
          contentFit="contain"
          contentPosition="left"
          style={{ height: 48, width: 160, borderRadius: 8, backgroundColor: tile ?? undefined }}
          accessibilityLabel={academyName ?? t("mobile.auth.academyLogo")}
          accessible
        />
      ) : (
        <Wordmark height={28} />
      )}
      <View className="flex-row gap-3">
        <SpeedBar width={10} height={60} className="mt-1" />
        <View className="flex-1 gap-2">
          <Text
            accessibilityRole="header"
            className="font-display text-4xl uppercase leading-9 text-foreground"
          >
            {t("mobile.auth.tagline")}
          </Text>
          <Text className="font-body text-base leading-6 text-muted">
            {t("mobile.auth.subtitle")}
          </Text>
        </View>
      </View>
    </View>
  );
}

function OrRule() {
  const t = useT();
  return (
    <View className="flex-row items-center gap-3 py-1" accessible={false}>
      <View className="h-px flex-1 bg-separator" />
      <Text className="font-body text-xs uppercase text-muted">{t("mobile.auth.or")}</Text>
      <View className="h-px flex-1 bg-separator" />
    </View>
  );
}

/** The address being signed in, with a way back to change it. */
function EmailChip({ email, onChange }: { email: string; onChange: () => void }) {
  const t = useT();
  return (
    <Button
      size="sm"
      variant="secondary"
      testID="signIn.changeEmail"
      accessibilityLabel={t("mobile.auth.changeEmail", { email })}
      className="min-h-11 self-start"
      onPress={onChange}
    >
      <Icon as={ChevronLeft} mirror size={16} color="muted" />
      <Button.Label className="font-body-semibold text-sm" style={LTR_INPUT}>
        {email}
      </Button.Label>
    </Button>
  );
}

/** After "Email me a link": the same words whether or not the address has an account. */
function MagicLinkSent({
  email,
  resending,
  error,
  onResend,
  onBack,
}: {
  email: string;
  resending: boolean;
  error: string | null;
  onResend: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const [wait, setWait] = useState(30);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  return (
    <Rise index={0} className="gap-4" testID="signIn.magicSent">
      <Illustration name="empty-inbox" width={120} />
      <Text accessibilityRole="header" className="font-display text-3xl uppercase text-foreground">
        {t("mobile.auth.magicSent.title")}
      </Text>
      <Text className="font-body text-base leading-6 text-muted">
        {t("mobile.auth.magicSent.body", { email })}
      </Text>
      {error ? (
        <Text className="font-body text-sm text-danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        testID="signIn.magicResend"
        size="lg"
        variant="secondary"
        isDisabled={resending || wait > 0}
        onPress={() => {
          setWait(30);
          onResend();
        }}
      >
        {resending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {wait > 0
            ? t("mobile.auth.magicSent.resendIn", { seconds: wait })
            : t("mobile.auth.magicSent.resend")}
        </Button.Label>
      </Button>
      <Button testID="signIn.magicBack" size="lg" variant="ghost" onPress={onBack}>
        <Button.Label className="font-body-semibold">{t("mobile.auth.otherWay")}</Button.Label>
      </Button>
    </Rise>
  );
}
