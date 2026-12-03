/**
 * lib/finder/xls.ts — a small reader for the old Excel ".xls" files some states publish (D106). Pure.
 *
 * California's DRE serves its daily lists as Excel 5/95 workbooks (a compound file holding a
 * "Book" stream of BIFF5 records); other states use Excel 97 (BIFF8, a "Workbook" stream with a
 * shared string table). This reads the first sheet's text and number cells only: no formulas,
 * no macros, no embedded objects, nothing is ever run. Written here (about 200 lines) instead of
 * adding a spreadsheet library for two record types.
 */

export type Cell = string | number | null;

const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffe;
const FREE = 0xffffffff;

/** One named stream out of a compound file (OLE2), or null. */
export function readCfbStream(buf: Uint8Array, names: string[]): Uint8Array | null {
  if (buf.length < 512 || SIG.some((b, i) => buf[i] !== b)) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u16 = (o: number) => dv.getUint16(o, true);
  const u32 = (o: number) => dv.getUint32(o, true);
  const shift = u16(0x1e);
  if (shift !== 9 && shift !== 12) return null;
  const size = 1 << shift;
  const miniSize = 1 << u16(0x20);
  const cutoff = u32(0x38);
  const total = Math.ceil((buf.length - size) / size) + 1;
  const sector = (n: number) => {
    const out = new Uint8Array(size);
    const at = (n + 1) * size;
    if (at < buf.length) out.set(buf.subarray(at, Math.min(at + size, buf.length)));
    return out;
  };
  // The FAT's own sectors: 109 in the header, the rest along the DIFAT chain.
  const fatSecs: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(0x4c + i * 4);
    if (s !== FREE && s !== END) fatSecs.push(s);
  }
  let difat = u32(0x44);
  for (let guard = 0; difat !== END && difat !== FREE && guard < total; guard++) {
    const d = new DataView(sector(difat).buffer);
    for (let i = 0; i < size / 4 - 1; i++) {
      const s = d.getUint32(i * 4, true);
      if (s !== FREE && s !== END) fatSecs.push(s);
    }
    difat = d.getUint32(size - 4, true);
  }
  const fat: number[] = [];
  for (const s of fatSecs) {
    const d = new DataView(sector(s).buffer);
    for (let i = 0; i < size / 4; i++) fat.push(d.getUint32(i * 4, true));
  }
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; s !== END && s !== FREE && s < table.length && !seen.has(s); s = table[s]) {
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const read = (start: number, len: number) => {
    const secs = chain(start, fat);
    const out = new Uint8Array(secs.length * size);
    secs.forEach((s, i) => out.set(sector(s), i * size));
    return out.subarray(0, Math.min(len, out.length));
  };
  const dir = read(u32(0x30), Number.MAX_SAFE_INTEGER);
  const dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  type Entry = { name: string; type: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = dd.getUint16(o + 0x40, true);
    let name = "";
    for (let i = 0; i + 1 < Math.min(nameLen, 64) - 1; i += 2) name += String.fromCharCode(dd.getUint16(o + i, true));
    entries.push({ name, type: dd.getUint8(o + 0x42), start: dd.getUint32(o + 0x74, true), size: dd.getUint32(o + 0x78, true) });
  }
  const want = names.map((n) => n.toLowerCase());
  const e = entries.find((x) => x.type === 2 && want.includes(x.name.toLowerCase()));
  if (!e) return null;
  if (e.size >= cutoff) return read(e.start, e.size);
  // A small stream lives in the mini stream (the root entry's data), in 64-byte pieces.
  const root = entries[0];
  const ministream = read(root.start, root.size);
  const mfRaw = read(u32(0x3c), u32(0x40) * size);
  const mfd = new DataView(mfRaw.buffer, mfRaw.byteOffset, mfRaw.byteLength);
  const minifat: number[] = [];
  for (let i = 0; i + 4 <= mfRaw.length; i += 4) minifat.push(mfd.getUint32(i, true));
  const secs = chain(e.start, minifat);
  const out = new Uint8Array(secs.length * miniSize);
  secs.forEach((s, i) => out.set(ministream.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize));
  return out.subarray(0, e.size);
}

const latin1 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
};
const utf16 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
  return s;
};
const clean = (s: string) => s.replace(/\u0000+$/g, "").trim();

function rk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, v & 0xfffffffc, true);
    n = b.getFloat64(0, true);
  }
  return v & 1 ? n / 100 : n;
}

/** BIFF8's shared strings, which may run on into CONTINUE records (each of which restarts the 8/16-bit flag). */
function readSst(segs: Uint8Array[]): string[] {
  let si = 0;
  let pos = 8;
  const count = segs[0].length >= 8 ? new DataView(segs[0].buffer, segs[0].byteOffset).getUint32(4, true) : 0;
  const byte = () => {
    while (si < segs.length && pos >= segs[si].length) {
      si++;
      pos = 0;
    }
    return si < segs.length ? segs[si][pos++] : 0;
  };
  const u16 = () => byte() | (byte() << 8);
  const u32 = () => (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0;
  const out: string[] = [];
  for (let n = 0; n < count && si < segs.length; n++) {
    const cch = u16();
    let flags = byte();
    const runs = flags & 0x08 ? u16() : 0;
    const ext = flags & 0x04 ? u32() : 0;
    let s = "";
    for (let i = 0; i < cch; i++) {
      if (si < segs.length && pos >= segs[si].length) {
        si++;
        pos = 0;
        if (si < segs.length) flags = (flags & ~1) | (segs[si][pos++] & 1);
      }
      s += String.fromCharCode(flags & 1 ? u16() : byte());
    }
    for (let i = 0; i < runs * 4 + ext; i++) byte();
    out.push(s);
  }
  return out;
}

/** The first worksheet's cells as rows (row index → column index → value). */
export function readBiffFirstSheet(stream: Uint8Array): Cell[][] {
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const rows: Cell[][] = [];
  const put = (r: number, c: number, v: Cell) => {
    (rows[r] ??= [])[c] = v;
  };
  let biff8 = false;
  // Which substream we're in: workbook globals (0x0005) or a worksheet (0x0010). Only the first worksheet is read.
  let kind = 0;
  let sheetDone = false;
  let sst: string[] = [];
  let sstSegs: Uint8Array[] | null = null;
  for (let o = 0; o + 4 <= stream.length && !sheetDone; ) {
    const type = dv.getUint16(o, true);
    const len = dv.getUint16(o + 2, true);
    const d = stream.subarray(o + 4, o + 4 + len);
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    o += 4 + len;
    if (sstSegs && type !== 0x003c) {
      sst = readSst(sstSegs);
      sstSegs = null;
    }
    if (type === 0x0809 && d.length >= 4) {
      biff8 = v.getUint16(0, true) === 0x0600;
      kind = v.getUint16(2, true);
      continue;
    }
    if (type === 0x000a) {
      if (kind === 0x0010) sheetDone = true;
      kind = 0;
      continue;
    }
    if (type === 0x00fc) {
      sstSegs = [d];
      continue;
    }
    if (type === 0x003c && sstSegs) {
      sstSegs.push(d);
      continue;
    }
    if (kind !== 0x0010 || !isCell(type) || d.length < 6) continue;
    const r = v.getUint16(0, true);
    const c = v.getUint16(2, true);
    if (type === 0x0204) {
      const cch = v.getUint16(6, true);
      if (biff8) {
        const flags = d[8];
        put(r, c, clean(flags & 1 ? utf16(d.subarray(9, 9 + cch * 2)) : latin1(d.subarray(9, 9 + cch))));
      } else put(r, c, clean(latin1(d.subarray(8, 8 + cch))));
    } else if (type === 0x00fd && d.length >= 10) put(r, c, clean(sst[v.getUint32(6, true)] ?? ""));
    else if (type === 0x0203 && d.length >= 14) put(r, c, v.getFloat64(6, true));
    else if (type === 0x027e && d.length >= 10) put(r, c, rk(v.getUint32(6, true)));
    else if (type === 0x00bd) {
      const last = v.getUint16(d.length - 2, true);
      for (let col = c, at = 4; col <= last && at + 6 <= d.length - 2; col++, at += 6) put(r, col, rk(v.getUint32(at + 2, true)));
    }
  }
  return rows;
}

function isCell(type: number) {
  return type === 0x0204 || type === 0x00fd || type === 0x0203 || type === 0x027e || type === 0x00bd;
}

/** An .xls workbook's first sheet, or null when it isn't one. */
export function readXls(buf: Uint8Array): Cell[][] | null {
  const s = readCfbStream(buf, ["Book", "Workbook"]);
  return s ? readBiffFirstSheet(s) : null;
}

/** An Excel date serial (1900 system) as YYYY-MM-DD. */
export function excelDate(n: number): string | null {
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);
}
