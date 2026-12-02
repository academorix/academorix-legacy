// ACA-2952 u5: the live score link's page, the token in the fragment (`/live#token=…`), read in the
// browser only. An older `/live/<token>` link redirects here once ([token]/page.tsx).
import { scoreboardRoute } from "@/src/components/scoreboard/scoreboard-route";

const route = scoreboardRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
