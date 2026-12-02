import { compareHubRoute } from "@/src/components/land/routes/compare-route";

const route = compareHubRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
