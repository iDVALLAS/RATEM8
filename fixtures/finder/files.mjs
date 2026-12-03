// fixtures/finder/files.mjs — writers for the small, INVENTED state files Agent Finder's tests read
// (D106, D106.1). Nothing here is fetched; every name and number a test passes in is made up.
//
// - book(head, rows, sheetName) + cfb(stream): an Excel 5/95 workbook (BIFF5 "Book" stream in an OLE2
//   compound file), the way California DRE serves its .xls lists (make-ca-dre-mlo.mjs).
// - zip(files): a ZIP with deflated entries and a central directory, the way states serve zipped CSVs.
// - xlsx(rows): a one-sheet .xlsx with shared strings, the way Connecticut's Department of Banking serves its list.
import { deflateRawSync, crc32 } from "node:zlib";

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

/** A BIFF5 workbook: globals (BOF, one BOUNDSHEET, EOF), then one worksheet of LABEL and NUMBER cells. */
export function book(head, rows, sheetName = "mlo_list") {
  const name = Buffer.from(sheetName, "latin1");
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
  [head, ...rows].forEach((row, r) => {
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

/** An OLE2 compound file holding one "Book" stream (mini stream under 4096 bytes), not padded at the end. */
export function cfb(stream) {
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
  return Buffer.concat([h, fatBuf, dir, ...(mini ? [miniFat] : []), data]);
}

/** A ZIP of { name: text or bytes }, each entry deflated. */
export function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(raw) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(central.length / 2, 8);
  eocd.writeUInt16LE(central.length / 2, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, eocd]);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const colName = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));

/** A one-sheet .xlsx: every cell a shared string. */
export function xlsx(rows) {
  const strings = [];
  const index = new Map();
  const si = (v) => {
    if (!index.has(v)) {
      index.set(v, strings.length);
      strings.push(v);
    }
    return index.get(v);
  };
  const sheetRows = rows
    .map((row, r) => `<row r="${r + 1}">${row.map((v, c) => (v === "" ? "" : `<c r="${colName(c)}${r + 1}" t="s"><v>${si(String(v))}</v></c>`)).join("")}</row>`)
    .join("");
  return zip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
  });
}
