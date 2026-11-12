import type { DomWebViewProps, DomWebViewRef } from "@expo/dom-webview";
import { requireOptionalNativeModule } from "expo";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";

import { Empty } from "@/components/ui/empty";
import { SheetHeader } from "@/components/ui/sheet-header";
import { useI18n } from "@/lib/i18n";
import { chatwootEvent, chatwootIdentityScript, chatwootWidgetUrl } from "@/lib/support-chat";
import { useMobileSupportChat } from "@/lib/use-support-chat";

/*
 * Support chat with Chatwoot (self-hosted at support.academorix.com, UAE), opened from Help's
 * "Chat with support" while the provider is Chatwoot and the whole gate holds (operator flag,
 * guardian, recorded consent, the server's identity; lib/use-support-chat.ts).
 *
 * The widget page loads from the Chatwoot server in `@expo/dom-webview`. When it says it has
 * loaded, the server-signed identity (identifier + HMAC), the allow-listed attributes, the
 * language and the colour scheme are handed to it — nothing else. If the gate stops holding
 * (consent withdrawn, flag off) the sheet closes. A binary built before the WebView module was
 * added shows "update the app" instead of failing.
 */

type WebViewComponent = ComponentType<DomWebViewProps & RefAttributes<DomWebViewRef>>;

let webView: WebViewComponent | null | undefined;

/** The WebView, or null when this binary has no native module for it (an older build). */
function loadWebView(): WebViewComponent | null {
  if (webView !== undefined) return webView;
  try {
    webView = requireOptionalNativeModule("ExpoDomWebViewModule")
      ? // Required lazily: the native view must exist before its JS module is evaluated.
        (require("@expo/dom-webview") as { WebView: WebViewComponent }).WebView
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
  const ref = useRef<DomWebViewRef>(null);
  const identified = useRef(false);
  const cw = chat.chatwoot;
  const WebView = cw ? loadWebView() : null;

  // The gate stopped holding while the sheet was open (consent withdrawn, flag off): close it.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (cw) setOpened(true);
    else if (opened && router.canGoBack()) router.back();
  }, [cw, opened]);

  const identify = () => {
    if (!cw || identified.current) return;
    identified.current = true;
    ref.current?.injectJavaScript(chatwootIdentityScript(cw.identity, locale, theme === "dark"));
  };

  // A widget that never says "loaded" (older Chatwoot) still gets the identity.
  useEffect(() => {
    if (!cw) return;
    const timer = setTimeout(identify, 3000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cw]);

  return (
    <View className="flex-1 gap-3 bg-background px-4 pt-4" testID="help.chat.sheet">
      <SheetHeader title={t("support.mobile.chat.title")} />
      {cw && WebView ? (
        <View className="flex-1 overflow-hidden rounded-xl bg-surface">
          <WebView
            ref={ref}
            source={{ uri: chatwootWidgetUrl(cw.config, locale) }}
            style={{ flex: 1 }}
            containerStyle={{ flex: 1 }}
            hideKeyboardAccessoryView
            onMessage={(e) => {
              const event = chatwootEvent(e.nativeEvent.data);
              if (event === "loaded") identify();
              if (event === "toggle" || event === "closeWindow") router.back();
            }}
          />
        </View>
      ) : (
        <Empty
          pictogram="message"
          title={t(cw ? "support.mobile.chat.updateApp" : "support.mobile.chat.unavailable")}
          testID="help.chat.unavailable"
        />
      )}
    </View>
  );
}
