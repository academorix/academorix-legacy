import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from "react";
import { Text, TurboModuleRegistry, View } from "react-native";
import type { WebView as WebViewType, WebViewProps } from "react-native-webview";
import { Skeleton } from "heroui-native";
import { CloudOff } from "lucide-react-native";
import { useUniwind } from "uniwind";

import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, type ErrorKind } from "@/src/components/ui/error-kind";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  chatwootEvent,
  chatwootIdentify,
  chatwootIdentityScript,
  chatwootNavigation,
  chatwootWidgetUrl,
} from "@/src/functions/support-chat.function";
import { useMobileSupportChat } from "@/src/hooks/use-support-chat";

/*
 * Support chat with Chatwoot (Figentra Desk, self-hosted at desk.figentra.com, UAE), opened from Help's
 * "Chat with support" while the provider is Chatwoot and the whole gate holds (operator flag,
 * guardian, recorded consent, the server's identity; src/hooks/use-support-chat.ts).
 *
 * The widget page loads in `react-native-webview`, locked to the pinned Chatwoot origin:
 *   - `originWhitelist` is that origin only: the library hands any other top-level URL to the
 *     operating system (browser / mail / phone) without loading it here; behind it,
 *     `onShouldStartLoadWithRequest` loads only that origin, opens anything else it still sees
 *     in expo-web-browser and refuses other origins inside frames;
 *   - no extra windows (`setSupportMultipleWindows={false}`), an incognito session (nothing
 *     kept on the device after the sheet closes), no file access;
 *   - the server-signed identity (identifier + HMAC), the allow-listed attributes, the language
 *     and the colour scheme are handed over when the widget says it has loaded, by a script that
 *     does nothing unless the page's own origin is the Chatwoot origin.
 * If the gate stops holding (consent withdrawn, flag off) the sheet closes. A binary built before
 * the WebView module was added shows "update the app" instead of failing (it needs a store build).
 */

type WebViewComponent = ComponentType<WebViewProps & RefAttributes<WebViewType>>;

let webView: WebViewComponent | null | undefined;

/** The WebView, or null when this binary has no native module for it (an older build). */
function loadWebView(): WebViewComponent | null {
  if (webView !== undefined) return webView;
  try {
    webView = TurboModuleRegistry.get("RNCWebViewModule")
      ? // Required lazily: the native module must exist before its JS module is evaluated.
        (require("react-native-webview") as { WebView: WebViewComponent }).WebView
      : null;
  } catch {
    webView = null;
  }
  return webView;
}

export default function SupportChat() {
  const { t, locale } = useI18n();
  const { theme } = useUniwind();
  const chat = useMobileSupportChat();
  const ref = useRef<WebViewType>(null);
  const identified = useRef(false);
  const cw = chat.chatwoot;
  const WebView = cw ? loadWebView() : null;

  // The gate stopped holding while the sheet was open (consent withdrawn, flag off): close it.
  const [opened, setOpened] = useState(false);
  // The widget page has not finished loading: a skeleton and a line say so instead of a blank frame.
  const [loaded, setLoaded] = useState(false);
  // The page could not load (no connection, or the server answered with an error): the sheet says
  // so with Try again, which loads the widget afresh, instead of a blank or half-drawn frame.
  const [failed, setFailed] = useState<ErrorKind | null>(null);
  const retry = () => {
    identified.current = false;
    setLoaded(false);
    setFailed(null);
  };
  useEffect(() => {
    if (cw) setOpened(true);
    else if (opened && router.canGoBack()) router.back();
  }, [cw, opened]);

  const identify = (trigger: "loaded" | "timer") => {
    if (!cw) return;
    const next = chatwootIdentify(trigger, identified.current);
    identified.current = next.confirmed;
    if (next.inject)
      ref.current?.injectJavaScript(
        chatwootIdentityScript(cw.identity, locale, theme === "dark", cw.config.baseUrl),
      );
  };

  // A widget that never says "loaded" (older Chatwoot) still gets the identity. The timer never
  // marks it done: on a slow connection the page may not be there yet, and "loaded" must still
  // identify when it arrives.
  useEffect(() => {
    if (!cw) return;
    const timer = setTimeout(() => identify("timer"), 3000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cw]);

  return (
    <View className="flex-1 gap-3 bg-background px-4 pt-4" testID="help.chat.sheet">
      <SheetHeader
        title={t("support.mobile.chat.title")}
        subtitle={t("support.mobile.chat.rowHint")}
      />
      {cw && WebView && failed ? (
        <Empty
          icon={CloudOff}
          testID="help.chat.error"
          title={t("mobile.ai.state.chatFailedTitle")}
          description={`${t(ERROR_COPY[failed].descriptionKey)} ${t("mobile.ai.state.chatUnavailableBody")}`}
          actionLabel={t("mobile.queryState.retry")}
          actionTestID="help.chat.retry"
          onAction={retry}
        />
      ) : cw && WebView ? (
        <View className="flex-1 overflow-hidden rounded-xl bg-surface">
          <WebView
            ref={ref}
            source={{ uri: chatwootWidgetUrl(cw.config, locale) }}
            originWhitelist={[cw.config.baseUrl]}
            // Keep this exact-origin check: the library's `originWhitelist` is a PREFIX match, so
            // "https://desk.figentra.com.evil.example" would pass it. `chatwootNavigation`
            // compares the parsed origin (tested in src/functions/__tests__/support-chat.test.ts).
            onShouldStartLoadWithRequest={(req) => {
              const where = chatwootNavigation(req.url, cw.config.baseUrl, req.isTopFrame ?? true);
              if (where === "external")
                void WebBrowser.openBrowserAsync(req.url).catch(() => undefined);
              return where === "load";
            }}
            onLoadEnd={() => setLoaded(true)}
            onError={() => setFailed("network")}
            onHttpError={() => setFailed("server")}
            setSupportMultipleWindows={false}
            incognito
            allowFileAccess={false}
            allowsLinkPreview={false}
            javaScriptCanOpenWindowsAutomatically={false}
            hideKeyboardAccessoryView
            style={{ flex: 1 }}
            onMessage={(e) => {
              // Only the Chatwoot page may talk to the app.
              if (chatwootNavigation(e.nativeEvent.url, cw.config.baseUrl, true) !== "load") return;
              const event = chatwootEvent(e.nativeEvent.data);
              if (event === "loaded") identify("loaded");
              if (event === "toggle" || event === "closeWindow") router.back();
            }}
          />
          {loaded ? null : (
            <View
              accessibilityLiveRegion="polite"
              testID="help.chat.connecting"
              className="absolute inset-0 gap-3 bg-surface p-4"
            >
              <Text className="font-body-semibold text-sm text-muted">
                {t("mobile.help.chat.connecting")}
              </Text>
              <Skeleton className="h-14 w-3/4 rounded-xl" />
              <Skeleton className="h-14 w-2/3 self-end rounded-xl" />
              <Skeleton className="h-14 w-3/4 rounded-xl" />
            </View>
          )}
        </View>
      ) : (
        <Empty
          pictogram="message"
          title={t(cw ? "support.mobile.chat.updateApp" : "support.mobile.chat.unavailable")}
          description={t("mobile.ai.state.chatUnavailableBody")}
          testID="help.chat.unavailable"
        />
      )}
    </View>
  );
}
