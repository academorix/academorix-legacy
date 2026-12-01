import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import { PHOTOS, type PhotoId } from "@/src/functions/marketing/photos.function";

/** The verified mark on a staff member's official photo (apps/academorix/docs/src/internal/standards/ui.md 5f). */
export function Verified({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("hp-vf", className)}>
      <Check />
    </span>
  );
}

/**
 * A person's face: staff show their official photo from the library with the verified mark,
 * families and athletes their own drawn character. Decorative: the name is written beside it.
 */
export function Face({
  photo,
  avatar,
  size,
  priority,
}: {
  photo?: string;
  avatar?: string;
  size: number;
  priority?: boolean;
}) {
  const meta = photo && photo in PHOTOS ? PHOTOS[photo as PhotoId] : null;
  if (meta) {
    return (
      <span className="hp-face" style={{ width: size, height: size }}>
        <Image
          alt=""
          height={size * 2}
          priority={priority}
          sizes={`${size}px`}
          src={meta.src}
          style={{ objectPosition: meta.focus ?? "50% 30%" }}
          width={size * 2}
        />
        <Verified />
      </span>
    );
  }
  if (!avatar) return null;
  return (
    <span className="hp-face" style={{ width: size, height: size }}>
      <Image unoptimized alt="" height={size} priority={priority} src={avatar} width={size} />
    </span>
  );
}
