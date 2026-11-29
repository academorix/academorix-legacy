"use client";

import { Check, Copy, Link as LinkIcon } from "@gravity-ui/icons";
import { useState } from "react";

/**
 * Copies one value to the clipboard: the page's address ("Copy page link" on the rail) or a prompt
 * (the developer pages' MCP prompts). It writes nothing anywhere else and keeps nothing: the
 * "Copied" word is component state, said through a polite live region, gone on the next render of
 * the page.
 * `row` is the rail's text row; `icon` the small button in a prompt box (its name is `label`).
 */
export function CopyButton({
  value,
  label,
  copied,
  failed,
  variant,
}: {
  value: string;
  label: string;
  copied: string;
  failed: string;
  variant: "row" | "icon";
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  const said = state === "copied" ? copied : state === "failed" ? failed : "";
  if (variant === "icon") {
    return (
      <>
        <button aria-label={label} className="help-prompt-copy" type="button" onClick={copy}>
          {state === "copied" ? (
            <Check aria-hidden className="help-ic" />
          ) : (
            <Copy aria-hidden className="help-ic" />
          )}
        </button>
        <span aria-live="polite" className="sr-only">
          {said}
        </span>
      </>
    );
  }
  return (
    <>
      <button className="help-short-item" type="button" onClick={copy}>
        <LinkIcon aria-hidden className="help-ic" />
        {label}
      </button>
      <span aria-live="polite" className="help-copied">
        {said}
      </span>
    </>
  );
}
