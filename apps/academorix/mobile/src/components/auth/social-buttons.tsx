import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useUniwind } from "uniwind";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useT } from "@/src/components/i18n/i18n";
import {
  appleAvailable,
  appleIdToken,
  googleAvailable,
  googleIdToken,
  type SocialToken,
} from "@/src/functions/social-sign-in.function";

/*
 * "Continue with Apple" / "Continue with Google", per each provider's brand rules: Apple's own
 * native button (black on light, white on dark), Google's neutral button with the four-colour G
 * (https://developers.google.com/identity/branding-guidelines). Apple is offered whenever Google
 * is, on iOS (App Store guideline 4.8). Both are 48 pt tall with the same corner radius.
 * A cancelled sheet resolves quietly; any other failure goes to `onError`.
 */

const HEIGHT = 48;
const RADIUS = 12;

export function SocialButtons({
  disabled,
  onToken,
  onError,
}: {
  disabled: boolean;
  onToken: (token: SocialToken) => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const [apple, setApple] = useState(false);
  const [pending, setPending] = useState<"apple" | "google" | null>(null);
  const google = googleAvailable();

  useEffect(() => {
    void appleAvailable().then(setApple);
  }, []);

  // Guideline 4.8: on iOS Google is only offered next to Sign in with Apple.
  const showGoogle = google && (apple || process.env.EXPO_OS !== "ios");
  if (!apple && !showGoogle) return null;

  const run = async (provider: "apple" | "google") => {
    if (pending || disabled) return;
    setPending(provider);
    try {
      const token = await (provider === "apple" ? appleIdToken() : googleIdToken());
      if (token) await onToken(token);
    } catch (e) {
      onError(e);
    } finally {
      setPending(null);
    }
  };

  return (
    <View className="gap-3">
      {apple ? (
        <View
          testID="signIn.apple"
          pointerEvents={disabled || pending ? "none" : "auto"}
          style={{ opacity: disabled || pending ? 0.6 : 1 }}
        >
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={
              dark
                ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
            }
            cornerRadius={RADIUS}
            style={{ height: HEIGHT, width: "100%" }}
            onPress={() => void run("apple")}
          />
        </View>
      ) : null}
      {showGoogle ? (
        <Pressable
          testID="signIn.google"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.auth.google")}
          accessibilityState={{ disabled: disabled || !!pending, busy: pending === "google" }}
          disabled={disabled || !!pending}
          onPress={() => void run("google")}
          className="flex-row items-center justify-center gap-3 border px-4"
          style={{
            height: HEIGHT,
            borderRadius: RADIUS,
            backgroundColor: dark ? "#131314" : "#FFFFFF",
            borderColor: dark ? "#8E918F" : "#747775",
            opacity: disabled ? 0.6 : 1,
          }}
        >
          {pending === "google" ? <ButtonSpinner /> : <GoogleG />}
          <Text
            className="font-body-semibold text-base"
            style={{ color: dark ? "#E3E3E3" : "#1F1F1F" }}
            maxFontSizeMultiplier={1.6}
          >
            {t("mobile.auth.google")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Google's standard "G" mark (unaltered colours, as the brand rules require). */
function GoogleG() {
  return (
    <Svg width={20} height={20} viewBox="0 0 48 48" accessibilityElementsHidden>
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}
