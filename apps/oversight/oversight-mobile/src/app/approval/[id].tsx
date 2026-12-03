import { useLocalSearchParams } from "expo-router";

import { ApprovalRecord } from "@/src/components/approval-record/approval-record";

/** An approval pushed as its own screen (a phone; a tablet shows it in the pane beside the inbox). */
export default function ApprovalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApprovalRecord approvalId={id} />;
}
