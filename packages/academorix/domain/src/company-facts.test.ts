import { describe, expect, it } from "vitest";

import {
  COMPANY_FACTS,
  LEGAL_FORM,
  companyLine,
  companyRegistration,
  type CompanyFacts,
} from "./company-facts";

describe("company facts (ACA-2113, ACA-2547)", () => {
  it("names the company Figentra Technologies FZ-LLC, its only registered entity", () => {
    expect(COMPANY_FACTS.legalName).toBe("Figentra Technologies FZ-LLC");
    expect(COMPANY_FACTS.countryCode).toBe("AE");
  });

  it("builds the name from the one legal-form constant (the switch point)", () => {
    expect(LEGAL_FORM).toBe("FZ-LLC");
    expect(COMPANY_FACTS.legalName).toBe(`Figentra Technologies ${LEGAL_FORM}`);
    // Never the unregistered form: the name ends in the legal form, nothing else.
    expect(COMPANY_FACTS.legalName.endsWith(` ${LEGAL_FORM}`)).toBe(true);
    expect(COMPANY_FACTS.legalName.split(" ")).toEqual(["Figentra", "Technologies", "FZ-LLC"]);
  });

  it("holds no licence, authority or address until the new licence is issued", () => {
    expect(COMPANY_FACTS.licenceNumber).toBeNull();
    expect(COMPANY_FACTS.authority).toBeNull();
    expect(COMPANY_FACTS.address).toBeNull();
    expect(companyRegistration()).toBeNull();
    expect(companyLine()).toBe("Figentra Technologies FZ-LLC");
    // Exactly these facts: nothing of the former licence travels with the new name.
    expect(COMPANY_FACTS).toEqual({
      legalName: "Figentra Technologies FZ-LLC",
      licenceNumber: null,
      authority: null,
      address: null,
      countryCode: "AE",
    });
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
      "Figentra Technologies FZ-LLC, licence 123, Unit 1, Building 2, Dubai",
    );
  });

  it("is frozen", () => {
    expect(Object.isFrozen(COMPANY_FACTS)).toBe(true);
  });
});
