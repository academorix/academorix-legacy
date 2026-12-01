import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { AtSign, Keyboard, List, ListOrdered, type LucideIcon } from "lucide-react-native";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { View, type TextInputInstance } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  KeyboardController,
  KeyboardProvider,
  KeyboardStickyView,
  useKeyboardState,
} from "react-native-keyboard-controller";

import { useI18n } from "@/src/components/i18n/i18n";

import { GlassSurface } from "../ui/glass";
import { Icon } from "../ui/icon";

/*
 * Keyboard-attached formatting bar (row 4.23) for messaging and coach notes. Messages and notes
 * are plain text, so the actions are the ones plain text can show: bullet list, numbered list,
 * @mention (messages only) and "hide keyboard". The bar sits on `KeyboardStickyView`, glass on
 * iOS 26+ and a plain surface elsewhere.
 */

export type FormatAction = "bullet" | "numbered" | "mention";

interface Selection {
  start: number;
  end: number;
}

/** Start of the line holding `index`. */
const lineStart = (text: string, index: number) => text.lastIndexOf("\n", index - 1) + 1;

/** Apply one action to `text` at `sel`; returns the new text and caret. Pure. */
export function applyFormat(
  text: string,
  sel: Selection,
  action: FormatAction,
): { text: string; caret: number } {
  if (action === "mention") {
    const next = text.slice(0, sel.start) + "@" + text.slice(sel.end);
    return { text: next, caret: sel.start + 1 };
  }
  const at = lineStart(text, sel.start);
  let prefix = "• ";
  if (action === "numbered") {
    const prev = at > 0 ? text.slice(lineStart(text, at - 1), at - 1) : "";
    const n = /^(\d+)\. /.exec(prev);
    prefix = `${n ? Number(n[1]) + 1 : 1}. `;
  }
  // A line already carrying this marker is left alone.
  if (text.slice(at).startsWith(prefix)) return { text, caret: sel.start };
  return { text: text.slice(0, at) + prefix + text.slice(at), caret: sel.start + prefix.length };
}

/** Selection tracking + actions for one text field; spread `inputProps` onto the TextArea. */
export function useTextFormat(
  body: string,
  setBody: (v: string) => void,
  onCaret?: (end: number) => void,
) {
  const ref = useRef<TextInputInstance>(null);
  const sel = useRef<Selection>({ start: body.length, end: body.length });
  // Controlled selection only for the tick after an action, so the caret lands where we put it.
  const [forced, setForced] = useState<Selection | undefined>(undefined);
  const apply = useCallback(
    (action: FormatAction) => {
      const r = applyFormat(body, sel.current, action);
      setBody(r.text);
      sel.current = { start: r.caret, end: r.caret };
      setForced({ start: r.caret, end: r.caret });
      onCaret?.(r.caret);
      void Haptics.selectionAsync();
      ref.current?.focus();
    },
    [body, setBody, onCaret],
  );
  const inputProps = {
    selection: forced,
    onSelectionChange: (e: { nativeEvent: { selection: Selection } }) => {
      sel.current = e.nativeEvent.selection;
      setForced(undefined);
      onCaret?.(e.nativeEvent.selection.end);
    },
  };
  return { ref, apply, inputProps };
}

function BarButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      accessibilityLabel={label}
      testID={testID}
      onPress={onPress}
      className="size-11"
    >
      <Icon as={icon} size={20} />
    </Button>
  );
}

/** The row of buttons. */
export function FormatBar({
  onAction,
  mention = false,
}: {
  onAction: (a: FormatAction) => void;
  mention?: boolean;
}) {
  const { t } = useI18n();
  return (
    <GlassSurface className="flex-row items-center gap-1 px-2 py-1" style={{ borderRadius: 24 }}>
      <BarButton
        icon={List}
        label={t("mobile.keyboardBar.bullet")}
        testID="keyboardBar.bullet"
        onPress={() => onAction("bullet")}
      />
      <BarButton
        icon={ListOrdered}
        label={t("mobile.keyboardBar.numbered")}
        testID="keyboardBar.numbered"
        onPress={() => onAction("numbered")}
      />
      {mention ? (
        <BarButton
          icon={AtSign}
          label={t("mobile.keyboardBar.mention")}
          testID="keyboardBar.mention"
          onPress={() => onAction("mention")}
        />
      ) : null}
      <View className="flex-1" />
      <BarButton
        icon={Keyboard}
        label={t("mobile.keyboardBar.hide")}
        testID="keyboardBar.hide"
        onPress={() => void KeyboardController.dismiss()}
      />
    </GlassSurface>
  );
}

/*
 * Screens with no bottom composer of their own (new message, coach notes) hand their bar to a
 * host mounted once at the root, which pins it above the keyboard.
 */
let current: ReactNode = null;
const subscribers = new Set<() => void>();
const publish = (node: ReactNode) => {
  current = node;
  for (const f of subscribers) f();
};

/** Show `node` above the keyboard while mounted (pass null to hide). */
export function useKeyboardBar(node: ReactNode) {
  useEffect(() => {
    publish(node);
    return () => publish(null);
  }, [node]);
}

export function KeyboardBarHost() {
  const node = useSyncExternalStore(
    (cb) => {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    () => current,
  );
  const visible = useKeyboardState((s) => s.isVisible);
  if (!node || !visible) return null;
  return (
    <View pointerEvents="box-none" className="absolute inset-0 justify-end">
      <KeyboardStickyView>
        <View className="px-3 pb-2">{node}</View>
      </KeyboardStickyView>
    </View>
  );
}

/** App root: gesture handler + the keyboard controller's provider (needed by the sticky views). */
export function KeyboardRoot({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>{children}</KeyboardProvider>
    </GestureHandlerRootView>
  );
}
