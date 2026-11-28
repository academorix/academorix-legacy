import { useMemo } from "react";
import {
  useForm,
  type DefaultValues,
  type FieldValues,
  type Mode,
  type UseFormReturn,
} from "react-hook-form";
import type { z } from "zod/mini";

import type { FormDefinition } from "../core/define-form";
import { formResolver } from "../core/resolver";

/*
 * react-hook-form, bound to a form definition. Chosen over TanStack Form because:
 *  - one binding serves React DOM and React Native (`Controller`), so both adapters share it;
 *  - its error paths (`guardians.0.email`) are exactly zod's issue paths and ApiError.details,
 *    so `setError` puts a server error on the input that caused it with no translation;
 *  - it is uncontrolled by default — long create flows don't re-render on every keystroke;
 *  - the resolver seam lets this package own the zod → error mapping (tested here) instead of
 *    coupling to @hookform/resolvers' zod-version support.
 */

export interface UseZodFormOptions<V> {
  defaultValues: V;
  /** When errors first show. Default "onTouched" (after blur), then live. */
  mode?: Mode;
  reValidateMode?: Exclude<Mode, "onTouched" | "all">;
}

export function useZodForm<S extends z.ZodMiniType, C>(
  form: FormDefinition<S, C>,
  ctx: C,
  opts: UseZodFormOptions<z.input<S>>,
): UseFormReturn<z.input<S> & FieldValues, unknown, z.output<S> & FieldValues> {
  // The resolver reads `ctx` for field visibility; rebuild it only when ctx changes.
  const resolver = useMemo(() => formResolver(form, ctx), [form, ctx]);
  return useForm<z.input<S> & FieldValues, unknown, z.output<S> & FieldValues>({
    resolver: resolver as never,
    defaultValues: opts.defaultValues as DefaultValues<z.input<S> & FieldValues>,
    mode: opts.mode ?? "onTouched",
    reValidateMode: opts.reValidateMode ?? "onChange",
  });
}
