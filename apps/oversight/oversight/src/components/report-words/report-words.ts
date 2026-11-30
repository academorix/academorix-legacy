import { useI18n } from "@/components/i18n/i18n";

/*
 * The words every report screen shares: a report's title and one-line description by its id, and a
 * language edition in its own script (a language the app has no name for shows its code).
 */

export function useEditionNames() {
  const { format, td } = useI18n();
  return (codes: readonly string[]) =>
    format.list(codes.map((c) => td(`oversight.language.${c}`, c.toUpperCase())));
}

export function useReportWords() {
  const { td } = useI18n();
  return {
    title: (key: string) => td(`oversight.report.${key}.title`, key),
    description: (key: string) => td(`oversight.report.${key}.description`, ""),
  };
}
