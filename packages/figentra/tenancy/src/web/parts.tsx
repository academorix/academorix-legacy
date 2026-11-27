/* Small shared bits for the web entry — no UI-library dependency. */

import { initialsOf } from "@academorix/ui/names";

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 16 16"
    >
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

export function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 16 16"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

/**
 * The academy's letters on its brand colour — the monogram used when there is no logo. An academy
 * is not a person, so it keeps letters, from the one shared rule (`initialsOf`, `@academorix/ui/names`).
 */
export function TenantMark({
  name,
  color,
  logoUrl,
  size = 36,
}: {
  name: string;
  color: string;
  logoUrl: string | null;
  size?: number;
}) {
  const initials = initialsOf(name);
  if (logoUrl)
    return (
      <img
        alt=""
        className="shrink-0 rounded-lg object-cover"
        height={size}
        src={logoUrl}
        width={size}
      />
    );
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-white"
      style={{ backgroundColor: color, width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials}
    </span>
  );
}
