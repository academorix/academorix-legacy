import { libraryHubRoute } from "@/src/components/land/sections/library/hub-route";

// A type below six items redirects to its shelf on /resources (PAGE-TYPES section 6).
const route = libraryHubRoute();

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
