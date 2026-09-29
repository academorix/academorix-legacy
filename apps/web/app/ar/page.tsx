import { pageRoute } from "@/components/marketing/page-route";
import { softwareLd } from "@/lib/marketing/seo";

const route = pageRoute("home", "ar", { absoluteTitle: true, jsonLd: softwareLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
