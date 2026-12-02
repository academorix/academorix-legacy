import { describe, expect, it } from "vitest";

import {
  COMPANY_FACTS,
  COMPANY_NAME_STEM,
  LEGAL_FORM,
  LEGAL_NAME,
  LEGAL_CONTACT_EMAIL,
  companyLine,
  companyRegistration,
  type CompanyFacts,
} from "../core/company-facts";

describe("company facts (ACA-2113, ACA-2547)", () => {
  it("names the company Figentra Technologies FZ-LLC, its only registered entity", () => {
    expect(COMPANY_FACTS.legalName).toBe("Figentra Technologies FZ-LLC");
    expect(COMPANY_FACTS.countryCode).toBe("AE");
  });

  it("builds the name from the one legal-form constant (the switch point)", () => {
    expect(COMPANY_FACTS.legalName).toBe(`${COMPANY_NAME_STEM} ${LEGAL_FORM}`);
    // Never the unregistered form: the name ends in the legal form, nothing else.
    expect(COMPANY_FACTS.legalName.endsWith(` ${LEGAL_FORM}`)).toBe(true);
    expect(COMPANY_FACTS.legalName.split(" ")).toEqual([
      ...COMPANY_NAME_STEM.split(" "),
      LEGAL_FORM,
    ]);
  });

  it("names the company by its registered name, Figentra Technologies FZ-LLC", () => {
    // Owner decision 28 Nov 2026 (ACA-2547): the only registered entity. The unregistered
    // "... LLC" form waits for the new licence (ACA-2113).
    expect(COMPANY_FACTS.legalName).toBe("Figentra Technologies FZ-LLC");
    expect(LEGAL_NAME).toBe(COMPANY_FACTS.legalName);
    expect(COMPANY_FACTS.countryCode).toBe("AE");
  });

  it("gives the legal mailbox for legal and privacy requests (privacy@ is not activated)", () => {
    expect(LEGAL_CONTACT_EMAIL).toBe("legal@academorix.com");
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

  it("builds the name from one switch point, the legal form", () => {
    expect(`${COMPANY_NAME_STEM} ${LEGAL_FORM}`).toBe("Figentra Technologies FZ-LLC");
    expect(LEGAL_NAME).toBe(`${COMPANY_NAME_STEM} ${LEGAL_FORM}`);
    // The unregistered form is never the legal name while the licence is not issued.
    expect(LEGAL_NAME).not.toBe(`${COMPANY_NAME_STEM} LLC`);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(COMPANY_FACTS)).toBe(true);
  });
});
