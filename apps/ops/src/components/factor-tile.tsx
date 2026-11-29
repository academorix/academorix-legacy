import { Button, Spinner } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * One second-step choice (a passkey, an authenticator app) as a tall tile: icon, title, one line.
 * Its wait is its own (ACA-2432): the busy tile swaps its icon for a small spinner in the same
 * place and says so to a screen reader (`aria-busy`), the other tiles are disabled, and nothing is
 * drawn over the words (HeroUI's `isPending` centres a spinner over a button's content, which on a
 * two-line tile covered the text). A tile that is only waiting for a click shows no spinner.
 */
export function FactorTile({
  icon,
  title,
  hint,
  isPending = false,
  isDisabled = false,
  onPress,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  isPending?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      aria-busy={isPending || undefined}
      className="h-auto w-full flex-col items-start gap-1 py-3 text-start whitespace-normal"
      isDisabled={isDisabled || isPending}
      variant="secondary"
      onPress={onPress}
    >
      <span className="flex items-center gap-2 font-semibold">
        <span aria-hidden className="grid size-4 shrink-0 place-items-center">
          {isPending ? <Spinner size="sm" /> : icon}
        </span>
        {title}
      </span>
      <span className="text-xs font-normal text-muted">{hint}</span>
    </Button>
  );
}
