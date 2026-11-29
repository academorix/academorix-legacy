import { pageRoute } from "@/components/land/page-route";

/** The integrations directory: every provider the product connects, by category. */
const route = pageRoute("integrations");
export const generateMetadata = route.generateMetadata;
export default route.Page;
