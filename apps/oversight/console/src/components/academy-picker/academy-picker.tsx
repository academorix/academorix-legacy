import { useEffect, useMemo, useState } from "react";

import { Picker } from "@/components/picker/picker";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Choose an academy. The register can hold thousands, so the options are the server's: a page at a
 * time, narrowed by what is typed (a part of a name or of a licence number, after a short pause),
 * with "Load more" under the last. Never a list of every academy read at once and filtered here.
 */
export function AcademyPicker({
  label,
  value,
  onChange,
  selectedLabel,
  plannable,
  exclude,
  className,
  description,
  errorMessage,
  isRequired,
  isInvalid,
  isDisabled,
}: {
  label: string;
  value: string | null;
  onChange: (id: string | null, name?: string) => void;
  /** The chosen academy's name, when it is not on the page the search shows. */
  selectedLabel?: string;
  /** Only academies the official may plan an inspection for (the server's filter). */
  plannable?: boolean;
  /** Academies already chosen elsewhere on the screen: not offered again. */
  exclude?: readonly string[];
  className?: string;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  isRequired?: boolean;
  isInvalid?: boolean;
  isDisabled?: boolean;
}) {
  const { text } = useI18n();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);
  const { resource, paging } = useCursorList(
    "academies",
    "listAcademies",
    { ...(q ? { q } : {}), ...(plannable ? { plannable: true } : {}) },
    { tableId: "academy-picker", getId: (row) => row.academy.id },
  );
  const skip = useMemo(() => new Set(exclude), [exclude]);
  const rows = (resource.rows ?? []).filter((row) => !skip.has(row.academy.id));
  const options = rows.map((row) => ({
    id: row.academy.id,
    label: text(row.academy.name),
    textValue: row.licence.number,
  }));
  return (
    <Picker
      className={className}
      description={description}
      errorMessage={errorMessage}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      label={label}
      options={options}
      server={{
        onQuery: setTyped,
        loading: resource.rows === undefined || resource.query.isFetching,
        hasMore: paging.hasMore,
        loadingMore: paging.foot === "loading",
        onLoadMore: paging.loadMore,
        selectedLabel,
      }}
      value={value}
      onChange={(id) => onChange(id, options.find((o) => o.id === id)?.label)}
    />
  );
}
