import { Calendar, Cube, FileText, Hashtag, Person, PersonPlus, Persons } from "@gravity-ui/icons";
import type { ReactNode } from "react";

const cls = "size-4 shrink-0 text-muted";

/** One glyph per kind of found record (the kind is also always written beside it). */
export function kindIcon(kind: string): ReactNode {
  switch (kind) {
    case "athlete":
    case "staff":
      return <Person aria-hidden className={cls} />;
    case "guardian":
      return <Persons aria-hidden className={cls} />;
    case "team":
      return <Cube aria-hidden className={cls} />;
    case "document":
    case "invoice":
    case "order":
      return <FileText aria-hidden className={cls} />;
    case "session":
      return <Calendar aria-hidden className={cls} />;
    case "lead":
      return <PersonPlus aria-hidden className={cls} />;
    default:
      return <Hashtag aria-hidden className={cls} />;
  }
}
