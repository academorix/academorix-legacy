import { libraryEntryRoute } from "@/src/components/land/sections/library/entry-route";

const route = libraryEntryRoute();

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
