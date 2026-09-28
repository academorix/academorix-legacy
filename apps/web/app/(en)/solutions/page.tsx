import { SolutionsIndexPage, solutionsIndexMetadata } from "@/components/marketing/routes/solutions-index";

export const metadata = solutionsIndexMetadata("en");

export default function Page() {
  return <SolutionsIndexPage locale="en" />;
}
