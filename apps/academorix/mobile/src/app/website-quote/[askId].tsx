import { useMyQuoteAsk } from "@academorix/api/react";
import { useLocalSearchParams } from "expo-router";

import { QueryState } from "@/src/components/ui/screen";
import { QuoteAskBody } from "@/src/components/website/quote-ask";

/**
 * A guardian's answer to the academy's ask to quote them on its website (board QuotePermission),
 * opened by the notification `documents.quote_permission_asked` (ids only) and from Settings,
 * Your words on the website. Only the guardian asked can read it; anything else is not found.
 */
export default function WebsiteQuoteScreen() {
  const { askId } = useLocalSearchParams<{ askId: string }>();
  const q = useMyQuoteAsk(typeof askId === "string" ? askId : null);
  return (
    <QueryState query={q}>
      {(ask) => <QuoteAskBody ask={ask} refetch={() => q.refetch()} />}
    </QueryState>
  );
}
