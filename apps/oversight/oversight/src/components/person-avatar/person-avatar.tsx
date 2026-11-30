import {
  DRAWN_CHARACTER_KEYS,
  characterIndex,
  type LocalizedText,
  type PersonPicture,
} from "@academorix/oversight-api";
import { Avatar } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { VerifiedMark } from "@/components/verified-mark/verified-mark";
import { useI18n } from "@/components/i18n/i18n";
import { characterFile } from "@/functions/people.function";

/*
 * The ONE avatar of a person in this app. A copy of the console's RoleAvatar pattern (a person
 * without a photo is a drawn character picked from their stable id, `seed`), kept local so this
 * app imports nothing from apps/academorix/console.
 * TO BE REPLACED BY THE SHARED UI KIT when it carries the avatar for both apps; until then no
 * screen draws a face of its own: every person goes through `PersonAvatar` or `PersonLine`.
 *
 * - An approved official photo is drawn with the small verified mark (only that).
 * - Everyone else is drawn as the character their `seed` gives (`characterIndex`): the same
 *   person is the same face on every screen. The characters are the brand set in
 *   `public/people`; the server spreads the seeds of one list so neighbours differ.
 * - A person the server sent no picture for, or whose image did not load, shows their initials:
 *   never another person's picture and never a grey stand-in.
 * Never used for a child: a child has no picture.
 */

/** The drawn character a seed gives, as a file of the app's own people folder. */
export function characterSrc(seed: string): string {
  return characterFile(DRAWN_CHARACTER_KEYS[characterIndex(seed)]!);
}

/**
 * The two letters shown for an adult whose picture is missing, from the name as it is written in
 * Latin letters (a title such as "Dr" is not a name).
 */
function initialsOf(name: LocalizedText): string {
  const words = name.en
    .split(/\s+/)
    .filter((word) => word.length > 0 && !/^(dr|mr|mrs|ms|prof)\.?$/i.test(word));
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

export function PersonAvatar({
  person,
  size = "md",
}: {
  person: { name: LocalizedText; picture?: PersonPicture };
  size?: "sm" | "md" | "lg";
}) {
  const { t, text } = useI18n();
  const picture = person.picture;
  // The pictures that did not load, so a new picture is tried again.
  const [failed, setFailed] = useState<readonly string[]>([]);
  // A photo that cannot load is replaced by the person's own character, never by someone else's.
  const candidates =
    picture === undefined
      ? []
      : picture.kind === "photo"
        ? [picture.src, characterSrc(picture.seed)]
        : [characterSrc(picture.seed)];
  const src = candidates.find((c) => !failed.includes(c));
  const name = text(person.name);
  const verified = picture?.kind === "photo" && picture.verified && src === picture.src;
  return (
    <span className="relative inline-flex shrink-0 align-middle">
      <Avatar
        className={clsx(
          "rounded-full",
          size === "sm" && "size-6",
          size === "md" && "size-8",
          size === "lg" && "size-14",
        )}
      >
        {src !== undefined ? (
          <Avatar.Image
            alt={name}
            className="object-cover"
            src={src}
            onLoadingStatusChange={(status) => {
              if (status === "error") setFailed((f) => [...f, src]);
            }}
          />
        ) : null}
        {/* With a picture: the empty round surface while it loads. Without: the initials. */}
        <Avatar.Fallback
          aria-hidden={src !== undefined ? true : undefined}
          aria-label={src === undefined ? name : undefined}
          className={clsx(
            "font-medium",
            size === "sm" && "text-xs",
            size === "md" && "text-xs",
            size === "lg" && "text-base",
          )}
          role={src === undefined ? "img" : undefined}
        >
          {src === undefined ? <span dir="ltr">{initialsOf(person.name)}</span> : null}
        </Avatar.Fallback>
      </Avatar>
      {verified ? (
        <VerifiedMark
          className={clsx(
            "absolute",
            size === "lg" ? "-end-px -bottom-px" : "-end-0.5 -bottom-0.5",
          )}
          label={t("oversight.people.photoVerified")}
          size={size === "lg" ? "md" : "sm"}
        />
      ) : null}
    </span>
  );
}

/** An adult's avatar and name on one line, with an optional muted detail after the name. */
export function PersonLine({
  person,
  detail,
  size = "sm",
}: {
  person: { name: LocalizedText; picture?: PersonPicture };
  detail?: ReactNode;
  size?: "sm" | "md";
}) {
  const { text } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <PersonAvatar person={person} size={size} />
      <span className="min-w-0">
        {text(person.name)}
        {detail ? <span className="text-muted"> · {detail}</span> : null}
      </span>
    </span>
  );
}
