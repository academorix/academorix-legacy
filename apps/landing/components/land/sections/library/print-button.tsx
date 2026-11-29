"use client";

import { Printer } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

/** Prints the page (the browser's print dialog also saves it as a PDF). */
export function PrintButton({ label, className }: { label: string; className?: string }) {
  return (
    <Button className={className} variant="secondary" onPress={() => window.print()}>
      <Printer aria-hidden="true" className="size-4" />
      {label}
    </Button>
  );
}
