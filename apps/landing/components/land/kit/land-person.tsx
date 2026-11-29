"use client";

/**
 * A sample person on a landing picture (CTO, 27 Nov: a person never gets initials; ui.md "J
 * PersonAvatar"): `PersonAvatar`, their cast character from a demo id (`demoPeople`), never letters
 * and never a seed from the name. The part's own class sizes it (`size="auto"`), so a picture keeps
 * its box and its breakpoints. Named by the person unless the name is already beside it
 * (`decorative`). A client island, so server sections can draw it.
 */
import { PersonAvatar, type PersonKind } from "@academorix/ui/web";

export function LandPerson({
  name,
  demoId,
  kind = "staff",
  className,
  decorative = false,
}: {
  /** The sample person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** Their demo id from `demoPeople` (the fictional cast has no public ids). */
  demoId: string;
  kind?: PersonKind;
  /** The picture's own class: it sets the size, the ring and the ground. */
  className: string;
  /** The name is already beside it, or the picture is hidden from assistive tech. */
  decorative?: boolean;
}) {
  return (
    <PersonAvatar
      className={className}
      decorative={decorative}
      kind={kind}
      name={name}
      publicId={demoId}
      size="auto"
    />
  );
}
