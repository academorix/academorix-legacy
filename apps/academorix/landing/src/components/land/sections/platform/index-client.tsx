"use client";

/**
 * The area filter of the module index (`platformIndex`, ACA-2306, "Module index" in
 * apps/academorix/help/src/internal/standards/ui.md 5g.2): HeroUI `ToggleButtonGroup`, one choice, "All" first. The columns were
 * drawn on the server and come in as nodes; this only hides the ones outside the chosen area, so the
 * index is complete without script. Instant, no motion.
 */
import { ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { useState, type ReactNode } from "react";

const ALL = "all";

export function IndexFilter({
  label,
  allLabel,
  columns,
}: {
  label: string;
  allLabel: string;
  columns: readonly { key: string; title: string; node: ReactNode }[];
}) {
  const [chosen, setChosen] = useState<string>(ALL);
  const choices = [{ key: ALL, title: allLabel }, ...columns];
  return (
    <>
      <ToggleButtonGroup
        disallowEmptySelection
        aria-label={label}
        className="pf-idx-filter"
        selectedKeys={[chosen]}
        selectionMode="single"
        onSelectionChange={(keys) => {
          const [next] = [...keys];
          if (typeof next === "string") setChosen(next);
        }}
      >
        {choices.map((c) => (
          <ToggleButton key={c.key} className="pf-idx-choice" id={c.key}>
            {c.title}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <div className="pf-idx" data-filtered={chosen === ALL ? undefined : ""}>
        {columns.map((c) => (
          <section
            key={c.key}
            aria-label={c.title}
            className="pf-idx-col"
            hidden={chosen !== ALL && chosen !== c.key}
          >
            {c.node}
          </section>
        ))}
      </div>
    </>
  );
}
