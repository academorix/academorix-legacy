"use client";

import { Printer } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";

/** Prints the page (the browser's print dialog also saves it as a PDF). */
export function PrintButton({ label, className }: { label: string; className?: string }) {
  return (
    <button
      className={cn(
        String(buttonVariants({ variant: "outline" })),
        "gap-2 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className,
      )}
      type="button"
      onClick={() => window.print()}
    >
      <Printer aria-hidden="true" className="size-4" />
      {label}
    </button>
  );
}
