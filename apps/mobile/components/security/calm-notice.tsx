import { ShieldCheck } from "lucide-react-native";
import type { ReactNode } from "react";

import { Notice } from "@/components/ui/notice";

type Kind = "info" | "warning" | "danger";

/*
 * A quiet message block for the calm screens: an icon, the words and (optionally) one action under
 * them. The icon and the words carry the meaning, the soft fill only supports them. A danger or
 * warning block is read out when it appears (live region). A thin wrapper on the shared `Notice`.
 */
export function CalmNotice({
  kind = "info",
  text,
  testID,
  children,
}: {
  kind?: Kind;
  text: string;
  testID?: string;
  /** An action or a link under the text. */
  children?: ReactNode;
}) {
  return (
    <Notice
      tone={kind}
      icon={kind === "warning" ? ShieldCheck : undefined}
      radius="lg"
      bordered={false}
      calm
      role={kind === "danger" ? "alert" : "none"}
      liveRegion={kind === "info" ? "none" : "polite"}
      action={children}
      testID={testID}
    >
      {text}
    </Notice>
  );
}
