import { Hammer } from "lucide-react-native";

import { Empty } from "./ui/empty";

/** Stand-in for a screen not built yet. Names the TASKS.md item that owns it. */
export function Placeholder({ title, task }: { title: string; task: string }) {
  return <Empty icon={Hammer} title={title} description={`Being built — ${task} in TASKS.md.`} />;
}
