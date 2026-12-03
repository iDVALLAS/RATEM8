// fixtures/finder/make-ca-dre-mlo.mjs — writes two small, INVENTED copies of California DRE's
// mlo_list.xls (D106) for lib/finder/ca-dre-mlo.test.ts. Same layout as the real file: an OLE2
// compound file holding one "Book" stream of Excel 5/95 (BIFF5) records, a worksheet-only BOF,
// LABEL cells for text and NUMBER cells for the expiration date (an Excel serial), the same 20
// column names, and a file that isn't padded to a whole sector at the end. Day 1 is small enough to
// sit in the mini stream; day 2 is padded with company rows so it uses ordinary sectors, so both
// paths are read. Every name, number, address and phone here is made up (555-01xx).
//
//   node fixtures/finder/make-ca-dre-mlo.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

function rec(type, body) {
  const b = Buffer.alloc(4 + body.length);
  b.writeUInt16LE(type, 0);
  b.writeUInt16LE(body.length, 2);
  body.copy(b, 4);
  return b;
}
function bofOf(dt) {
  const bof = Buffer.alloc(8);
  bof.writeUInt16LE(0x0500, 0);
  bof.writeUInt16LE(dt, 2);
  bof.writeUInt16LE(0x0c92, 4);
  bof.writeUInt16LE(0x07ca, 6);
  return rec(0x0809, bof);
}
function book(rows) {
  // Workbook globals (BOF, one BOUNDSHEET naming the sheet, EOF), then the worksheet, as in the real file.
  const name = Buffer.from("mlo_list", "latin1");
  const sheetRec = (pos) => {
    const b = Buffer.alloc(7 + name.length);
    b.writeUInt32LE(pos, 0);
    b.writeUInt16LE(0, 4);
    b.writeUInt8(name.length, 6);
    name.copy(b, 7);
    return rec(0x0085, b);
  };
  const globalsLen = bofOf(5).length + sheetRec(0).length + 4;
  const parts = [bofOf(5), sheetRec(globalsLen), rec(0x000a, Buffer.alloc(0))];
  parts.push(bofOf(0x0010));
  [HEAD, ...rows].forEach((row, r) => {
    row.forEach((v, c) => {
      if (v === "") return;
      if (typeof v === "number") {
        const b = Buffer.alloc(14);
        b.writeUInt16LE(r, 0);
        b.writeUInt16LE(c, 2);
        b.writeUInt16LE(15, 4);
        b.writeDoubleLE(v, 6);
        parts.push(rec(0x0203, b));
      } else {
        const s = Buffer.from(`${v}\u0000`, "latin1");
        const b = Buffer.alloc(8 + s.length);
        b.writeUInt16LE(r, 0);
        b.writeUInt16LE(c, 2);
        b.writeUInt16LE(15, 4);
        b.writeUInt16LE(s.length, 6);
        s.copy(b, 8);
        parts.push(rec(0x0204, b));
      }
    });
  });
  parts.push(rec(0x000a, Buffer.alloc(0)));
  return Buffer.concat(parts);
}

const S = 512;
const END = 0xfffffffe;
const FREE = 0xffffffff;
function entry(name, type, start, size, child = FREE) {
  const e = Buffer.alloc(128);
  e.fill(0);
  if (name) {
    const n = Buffer.from(`${name}\u0000`, "utf16le");
    n.copy(e, 0);
    e.writeUInt16LE(n.length, 0x40);
  }
  e.writeUInt8(type, 0x42);
  e.writeUInt8(1, 0x43);
  e.writeUInt32LE(FREE, 0x44);
  e.writeUInt32LE(FREE, 0x48);
  e.writeUInt32LE(child, 0x4c);
  e.writeUInt32LE(type ? start : 0, 0x74);
  e.writeUInt32LE(type ? size : 0, 0x78);
  return e;
}
function cfb(stream) {
  const mini = stream.length < 4096;
  const fat = new Array(S / 4).fill(FREE);
  fat[0] = 0xfffffffd;
  fat[1] = END;
  let dataStart;
  let rootStart = END;
  let rootSize = 0;
  let data;
  let miniFat = null;
  if (mini) {
    const pieces = Math.ceil(stream.length / 64);
    miniFat = Buffer.alloc(S, 0xff);
    for (let i = 0; i < pieces; i++) miniFat.writeUInt32LE(i === pieces - 1 ? END : i + 1, i * 4);
    fat[2] = END;
    data = Buffer.alloc(pieces * 64);
    stream.copy(data);
    rootStart = 3;
    rootSize = data.length;
    dataStart = 3;
  } else {
    data = stream;
    dataStart = 2;
  }
  const n = Math.ceil(data.length / S);
  for (let i = 0; i < n; i++) fat[dataStart + i] = i === n - 1 ? END : dataStart + i + 1;
  const h = Buffer.alloc(S, 0);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(h, 0);
  h.writeUInt16LE(0x3e, 0x18);
  h.writeUInt16LE(3, 0x1a);
  h.writeUInt16LE(0xfffe, 0x1c);
  h.writeUInt16LE(9, 0x1e);
  h.writeUInt16LE(6, 0x20);
  h.writeUInt32LE(1, 0x2c);
  h.writeUInt32LE(1, 0x30);
  h.writeUInt32LE(4096, 0x38);
  h.writeUInt32LE(mini ? 2 : END, 0x3c);
  h.writeUInt32LE(mini ? 1 : 0, 0x40);
  h.writeUInt32LE(END, 0x44);
  h.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) h.writeUInt32LE(i === 0 ? 0 : FREE, 0x4c + i * 4);
  const fatBuf = Buffer.alloc(S);
  fat.forEach((v, i) => fatBuf.writeUInt32LE(v >>> 0, i * 4));
  const dir = Buffer.concat([entry("Root Entry", 5, rootStart, rootSize, 1), entry("Book", 2, mini ? 0 : dataStart, stream.length), entry("", 0, 0, 0), entry("", 0, 0, 0)]);
  const body = Buffer.concat([h, fatBuf, dir, ...(mini ? [miniFat] : []), data]);
  // Like the real file: not padded out to a whole sector.
  return body;
}

writeFileSync(join(HERE, "ca-dre-mlo-day1.xls"), cfb(book(DAY1)));
writeFileSync(join(HERE, "ca-dre-mlo-day2.xls"), cfb(book(DAY2)));
console.log("wrote ca-dre-mlo-day1.xls and ca-dre-mlo-day2.xls");
