import { pageRoute } from "@/src/components/land/page-route";
import { homeLd } from "@/src/functions/marketing/seo.function";

const route = pageRoute("home", { absoluteTitle: true, jsonLd: homeLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
