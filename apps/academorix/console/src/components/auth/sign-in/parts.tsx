import { ArrowLeft } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

/** The parts every step of the sign-in form shares. */

/** "Back" on a step: a ghost button, the arrow mirrors in Arabic. */
export function BackButton({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Button size="sm" variant="ghost" onPress={onPress}>
      <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      {t("auth.signIn.back")}
    </Button>
  );
}

/** One step's card: an optional Back, then the step's own content. */
export function StepCard({
  onBack,
  children,
  testId,
}: {
  onBack?: () => void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <Card className="space-y-5 p-5" data-testid={testId}>
      {onBack ? <BackButton onPress={onBack} /> : null}
      {children}
    </Card>
  );
}

/** "or" between two ways in. Decorative lines; the word is for sighted readers only. */
export function OrDivider({ className }: { className?: string }) {
  const t = useT();
  return (
    <div aria-hidden className={["flex items-center gap-3 text-muted", className].join(" ")}>
      <span className="h-px flex-1 bg-separator" />
      <span className="type-caption">{t("auth.signIn.or")}</span>
      <span className="h-px flex-1 bg-separator" />
    </div>
  );
}
