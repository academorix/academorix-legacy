import { sportRoute } from "@/src/components/land/sections/sports/sport-route";

const route = sportRoute();
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
