import { HONEYPOT } from "@/lib/forms/schemas";

/**
 * Spam trap: an input people never see or reach by keyboard, which form-filling bots fill.
 * The route handler drops any submission where it isn't empty.
 */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden className="absolute -start-[10000px] top-auto size-px overflow-hidden">
      <label>
        Leave this empty
        <input
          autoComplete="off"
          name={HONEYPOT}
          tabIndex={-1}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}

/** Form-level error from the server (rate limit, delivery), announced politely. */
export function FormAlert({ message }: { message: string | null }) {
  return (
    <p aria-live="polite" className={message ? "rounded-(--radius) bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground" : "sr-only"} role="status">
      {message ?? ""}
    </p>
  );
}
