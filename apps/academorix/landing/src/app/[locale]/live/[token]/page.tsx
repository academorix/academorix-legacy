// ACA-2952 u5: an older live score link (`/live/<token>`) redirects ONCE to `/live#token=…`.
// Live score tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { scoreboardRoute } from "@/src/components/scoreboard/scoreboard-route";

const route = scoreboardRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
