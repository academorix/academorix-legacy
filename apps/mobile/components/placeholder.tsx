import { Hammer } from "lucide-react-native";

import { useI18n } from "@/lib/i18n";

import { Empty } from "./ui/empty";

/** Stand-in for a screen not built yet. Names the TASKS.md item that owns it. */
export function Placeholder({ title, task }: { title: string; task: string }) {
  const { t } = useI18n();
  return (
    <Empty
      icon={Hammer}
      title={title}
      description={t("mobile.placeholder.description", { task })}
    />
  );
}
