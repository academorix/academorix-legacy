import { pageRoute } from "@/components/marketing/page-route";
import { SOFTWARE_LD } from "@/lib/marketing/seo";

const route = pageRoute("home", "ar", { absoluteTitle: true, jsonLd: SOFTWARE_LD });
export const generateMetadata = route.generateMetadata;
export default route.Page;
