import { pageRoute } from "@/components/marketing/page-route";
import { homeLd } from "@/lib/marketing/seo";

const route = pageRoute("home", { absoluteTitle: true, jsonLd: homeLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
