import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { toXlsx } from "../src/export-formats.js";

function readStoredZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const dataStart = nameStart + nameLength + extraLength;
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }
  return entries;
}

test("XLSX export creates an Office Open XML workbook with RTL layout and safe text cells", () => {
  const bytes = toXlsx(
    ["رقم العميل", "الاسم", "الإنفاق المسجل"],
    [[18, "=HYPERLINK(\"https://example.test\")", "125.50"]]
  );
  assert.deepEqual(Array.from(bytes.slice(0,4)), [0x50,0x4b,0x03,0x04]);

  const entries = readStoredZipEntries(bytes);
  assert.ok(entries.has("[Content_Types].xml"));
  assert.ok(entries.has("_rels/.rels"));
  assert.ok(entries.has("xl/workbook.xml"));
  assert.ok(entries.has("xl/styles.xml"));

  const contentTypes = entries.get("[Content_Types].xml");
  assert.match(contentTypes, /spreadsheetml\.sheet/);
  const sheet = entries.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /رقم العميل/);
  assert.match(sheet, /125\.5/);
  assert.match(sheet, /t="inlineStr"/);
  assert.doesNotMatch(sheet, /<f[ >]/);
});

test("PDF report renderer creates a paginated PDF without invoking browser print", async () => {
  const source = readFileSync(new URL("../static/report-export.js", import.meta.url), "utf8");
  const window = {};
  const context = {
    measureText(value) { return { width: String(value).length * 8 }; },
    fillRect() {}, strokeRect() {}, fillText() {}
  };
  const document = {
    createElement(name) {
      assert.equal(name, "canvas");
      return {
        width: 0,
        height: 0,
        getContext() { return context; },
        toBlob(callback) {
          callback(new Blob([new Uint8Array([0xff,0xd8,0xff,0xd9])], { type: "image/jpeg" }));
        }
      };
    }
  };
  runInNewContext(source, {
    window, document, Blob, TextEncoder, Uint8Array, DataView, ArrayBuffer,
    Promise, Date, Math, Number, String
  });

  const rows = Array.from({ length: 28 }, (_, index) => [index + 1, "عميل تجريبي " + (index + 1)]);
  const pdf = await window.NafaisReportExport.createPdfBlob({
    title: "تقرير العملاء",
    generated_at: "2026-12-21T10:00:00.000Z",
    headers: ["رقم العميل", "الاسم"],
    rows
  });
  assert.equal(pdf.type, "application/pdf");
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const body = new TextDecoder().decode(bytes);
  assert.ok(body.startsWith("%PDF-1.4"));
  assert.match(body, /\/Count 2/);
  assert.match(body, /\/Subtype \/Image/);
  assert.match(body, /startxref/);
  const contentStream = body.match(/\/Length (\d+) >>\nstream\n(q [^\r\n]*Q\n)endstream/);
  assert.ok(contentStream, "PDF page content stream must be present");
  assert.equal(Number(contentStream[1]), new TextEncoder().encode(contentStream[2]).length);
  assert.equal(source.includes("window.print"), false);
});
