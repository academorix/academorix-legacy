import { describe, expect, it } from "vitest";

import {
  COMPANY_FACTS,
  companyLine,
  companyRegistration,
  type CompanyFacts,
} from "./company-facts";

describe("company facts (ACA-2113)", () => {
  it("names the company Figentra Technologies LLC", () => {
    expect(COMPANY_FACTS.legalName).toBe("Figentra Technologies LLC");
    expect(COMPANY_FACTS.countryCode).toBe("AE");
  });

  it("holds no licence, authority or address until the new licence is issued", () => {
    expect(COMPANY_FACTS.licenceNumber).toBeNull();
    expect(COMPANY_FACTS.authority).toBeNull();
    expect(COMPANY_FACTS.address).toBeNull();
    expect(companyRegistration()).toBeNull();
    expect(companyLine()).toBe("Figentra Technologies LLC");
    expect(JSON.stringify(COMPANY_FACTS)).not.toMatch(/RAKEZ|47034892|FZ-LLC|Ras Al Khaimah/);
  });

  it("prints only the facts that hold text, never a placeholder", () => {
    const issued: CompanyFacts = {
      ...COMPANY_FACTS,
      licenceNumber: " 123 ",
      authority: "",
      address: { streetAddress: "Unit 1, Building 2", addressLocality: "Dubai" },
    };
    expect(companyRegistration(issued)).toBe("licence 123, Unit 1, Building 2, Dubai");
    expect(companyLine(issued)).toBe(
      "Figentra Technologies LLC, licence 123, Unit 1, Building 2, Dubai",
    );
  });

  it("is frozen", () => {
    expect(Object.isFrozen(COMPANY_FACTS)).toBe(true);
  });
});
