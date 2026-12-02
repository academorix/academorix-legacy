// The method tag on its own (no catalogue import), so a client part (the changelog's list) can draw
// it without shipping the iam facts file; components/api-parts.tsx re-exports it for the MDX map.

/** The HTTP methods a developer page names. */
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Whether a string is one of the methods (a catalogue entry's method, read as a string). */
export function isMethod(value: string): value is Method {
  return METHODS.some((m) => m === value);
}

/** Whether a method destroys, the one method that takes a tint (apps/academorix/docs/src/internal/standards/ui.md). */
export function destroys(method: Method): boolean {
  return method === "DELETE";
}

/**
 * A method tag (MDX `<MethodTag method>`; apps/academorix/docs/src/internal/standards/ui.md "API method tag and endpoint bar"): a
 * mono tag with 4 px corners, neutral for every method, the word carrying the method; only DELETE
 * takes the danger tint, because it destroys. Never a colour per method, never lime (lime means
 * chosen). The look is the help stylesheet's (`.help-method`).
 */
export function MethodTag({ method }: { method: Method }) {
  return (
    <span className="help-method" data-destroys={destroys(method) || undefined} dir="ltr">
      {method}
    </span>
  );
}
