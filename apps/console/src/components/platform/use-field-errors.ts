import { useCallback, useState } from "react";

import { fieldErrorsOf, mapFieldErrors, takeFieldErrors } from "@/components/platform/errors";

/**
 * Hook for mapping API field errors onto form fields (spec 056 §15).
 *
 * @param names - Optional array of field names to map; if omitted, all fields are mapped.
 * @returns An object with:
 *   - errors: current field errors as `Record<string, string>`
 *   - errorOf(name): get the error for a specific field
 *   - capture(error): capture errors from an API error, returns unmatched messages
 *   - captureLast(): capture from the last stored error (from `takeFieldErrors`)
 *   - clear(name?): clear one field or all fields
 */
export function useFieldErrors(names?: readonly string[]) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const errorOf = useCallback((name: string) => errors[name], [errors]);

  const capture = useCallback(
    (error: unknown): string[] => {
      const all = fieldErrorsOf(error);
      if (Object.keys(all).length === 0) {
        setErrors({});
        return [];
      }
      const { mapped, rest } = mapFieldErrors(all, names ?? Object.keys(all));
      setErrors(mapped);
      return rest;
    },
    [names],
  );

  const captureLast = useCallback((): string[] => {
    const all = takeFieldErrors();
    if (Object.keys(all).length === 0) {
      setErrors({});
      return [];
    }
    const { mapped, rest } = mapFieldErrors(all, names ?? Object.keys(all));
    setErrors(mapped);
    return rest;
  }, [names]);

  const clear = useCallback((name?: string) => {
    if (name) {
      setErrors(({ [name]: _gone, ...rest }) => rest);
    } else {
      setErrors({});
    }
  }, []);

  return {
    errors,
    errorOf,
    capture,
    captureLast,
    clear,
  };
}
