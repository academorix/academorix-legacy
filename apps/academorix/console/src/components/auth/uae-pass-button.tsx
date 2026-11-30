import { Fingerprint } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * "Sign in with UAE PASS" (backlog 16.4) per the UAE PASS Buttons Guidelines: its own full-width
 * button, the label in the page's language (EN / AR), never restyled into a generic social row.
 * shortcut: the fingerprint glyph stands in for the official UAE PASS mark; swap in the asset
 * from docs.uaepass.ae (owner action) before the UAE PASS assessment (16.8).
 */
export function UaePassButton({
  label = "auth.uaePass.signIn",
  isPending,
  onPress,
}: {
  label?: "auth.uaePass.signIn" | "auth.uaePass.link";
  isPending?: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  return (
    <Button
      fullWidth
      className="bg-foreground text-background"
      isPending={isPending}
      onPress={onPress}
    >
      <Fingerprint aria-hidden className="size-4" />
      {t(label)}
    </Button>
  );
}
