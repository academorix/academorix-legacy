import { HONEYPOT } from "@/src/functions/forms/schemas.function";

/**
 * Spam trap: an input people never see or reach by keyboard, which form-filling bots fill.
 * The route handler drops any submission where it isn't empty.
 */
export function Honeypot({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <div aria-hidden className="absolute -start-[10000px] top-auto size-px overflow-hidden">
      <label>
        {label}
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

/** Form-level error from the server (rate limit, delivery), announced assertively (an error, not a status). */
export function FormAlert({ message }: { message: string | null }) {
  return (
    <p
      className={
        message
          ? "rounded-(--radius-lg) bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
          : "sr-only"
      }
      role="alert"
    >
      {message ?? ""}
    </p>
  );
}
