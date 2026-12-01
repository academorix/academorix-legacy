// ACA-2952 u5: the pay link's page, the token in the fragment (`/pay#token=…`), read in the browser
// only. An older `/pay/<token>` link redirects here once ([token]/page.tsx).
import { payRoute } from "@/src/components/pay/pay-route";

const route = payRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
