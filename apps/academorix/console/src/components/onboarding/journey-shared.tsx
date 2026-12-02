import type { Answers } from "@academorix/api";
import { moneyErrorSentence } from "@/components/platform/notify";
import { isApiError } from "@academorix/api";
import { SIGNUP_COUNTRY_CURRENCY, type SignupCountry } from "@academorix/domain";
import { Chip, Label, Radio } from "@heroui/react";

/*
 * Small pieces the academy journey's steps share (read an answer, word an API error, a radio drawn
 * as a card). They lived in `academy-journey.tsx`; the fees step moved out and needs them too.
 */

export const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
export const list = (a: Answers | null, k: string): string[] | null =>
  a && Array.isArray(a[k]) ? [...(a[k] as readonly string[])] : null;
/** The refusal in words: a money refusal's own sentence, else the server's, else `fallback`. */
export const errorText = (e: unknown, fallback: string) =>
  moneyErrorSentence(e) ?? (isApiError(e) ? e.message : fallback);

export const CURRENCY_COUNTRY = Object.fromEntries(
  Object.entries(SIGNUP_COUNTRY_CURRENCY).map(([c, cur]) => [cur, c]),
) as Record<string, SignupCountry>;

/** A radio drawn as a card: the selected one carries the mark border (ui.md §4: never volt as a line). */
export function RadioCard({
  value,
  title,
  description,
  badge,
}: {
  value: string;
  title: string;
  description?: string;
  badge?: string;
}) {
  return (
    <Radio
      className="mt-0! w-full rounded-control border border-separator data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft"
      value={value}
    >
      <Radio.Content className="w-full items-start gap-3 p-4">
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label className="flex flex-wrap items-center gap-2 font-semibold">
            {title}
            {badge ? (
              <Chip color="accent" size="sm" variant="soft">
                {badge}
              </Chip>
            ) : null}
          </Label>
          {description ? <p className="type-small text-muted">{description}</p> : null}
        </span>
      </Radio.Content>
    </Radio>
  );
}
