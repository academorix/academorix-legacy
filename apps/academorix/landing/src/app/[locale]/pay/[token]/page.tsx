// ACA-2952 u5: an older pay link (`/pay/<token>`) redirects ONCE to `/pay#token=…`; `/pay/inv_…` is
// the app's invoice link. Pay links are minted at runtime: opt back out of dynamicParams = false.
export const dynamicParams = true;
import { payRoute } from "@/src/components/pay/pay-route";

const route = payRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
