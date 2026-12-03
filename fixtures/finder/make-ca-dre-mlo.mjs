// fixtures/finder/make-ca-dre-mlo.mjs — writes two small, INVENTED copies of California DRE's
// mlo_list.xls (D106) for lib/finder/ca-dre-mlo.test.ts. Same layout as the real file: an OLE2
// compound file holding one "Book" stream of Excel 5/95 (BIFF5) records, a worksheet-only BOF,
// LABEL cells for text and NUMBER cells for the expiration date (an Excel serial), the same 20
// column names, and a file that isn't padded to a whole sector at the end. Day 1 is small enough to
// sit in the mini stream; day 2 is padded with company rows so it uses ordinary sectors, so both
// paths are read. Every name, number, address and phone here is made up (555-01xx).
// The writers live in files.mjs (D106.1: the other states' test files use them too).
//
//   node fixtures/finder/make-ca-dre-mlo.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { book, cfb } from "./files.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HEAD = ["lastname_primary_name", "firstname_secondary_name", "name_suffix", "address_line_1", "address_line_2", "city_name", "usps_state_code", "zip_code", "calbre_license_id", "calbre_license_type", "calbre_license_status", "calbre_expiration_date", "nmls_id", "nmls_endorsement_type", "nmls_status", "nmls_entity_type", "sponsor_nmls_id", "phone_number", "sponsor_name", "contact_name"];

const person = (last, first, nmls, sponsor, status = "APPROVED", lic = "Licensed") => [last, first, "", "100 Example St", "", "SAMPLEVILLE", "CA", "90000", `0${nmls}`, "Salesperson", lic, 47000, String(nmls), "Real Estate License Endorsement", status, "INDIVIDUAL", String(sponsor), "(555) 555-0100", "", ""];
const company = (name, nmls) => [name, "", "", "1 Example Plaza", "", "SAMPLEVILLE", "CA", "90000", `0${nmls}`, "Corporation", "Licensed", 47000, String(nmls), "Real Estate Corporation License Endorsement", "APPROVED", "COMPANY", "", "(555) 555-0101", "", "EXAMPLE CONTACT"];

const DAY1 = [
  company("HARBOR EXAMPLE MORTGAGE INC", 900001),
  company("SUMMIT SAMPLE LENDING", 900002),
  person("RIVERA", "ALEX", 800001, 900001),
  person("NGUYEN", "BAO", 800002, 900001),
  person("OKAFOR", "CHIOMA", 800003, 900002),
  person("LINDQVIST", "DANA", 800004, 900002),
  person("PATEL", "EVAN", 800005, 900001),
];
// Day 2: Alex moved companies, Bao went inactive, Chioma left the list, Farah is new; Dana and Evan unchanged.
const DAY2 = [
  company("HARBOR EXAMPLE MORTGAGE INC", 900001),
  company("SUMMIT SAMPLE LENDING", 900002),
  person("RIVERA", "ALEX", 800001, 900002),
  person("NGUYEN", "BAO", 800002, 900001, "APPROVEDINACTIVE"),
  person("LINDQVIST", "DANA", 800004, 900002),
  person("PATEL", "EVAN", 800005, 900001),
  person("HADDAD", "FARAH", 800006, 900001),
  ...Array.from({ length: 30 }, (_, i) => company(`FILLER SAMPLE COMPANY ${i + 1}`, 910000 + i)),
];

writeFileSync(join(HERE, "ca-dre-mlo-day1.xls"), cfb(book(HEAD, DAY1)));
writeFileSync(join(HERE, "ca-dre-mlo-day2.xls"), cfb(book(HEAD, DAY2)));
console.log("wrote ca-dre-mlo-day1.xls and ca-dre-mlo-day2.xls");
