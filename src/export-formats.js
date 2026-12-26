const encoder = new TextEncoder();

const NUMERIC_HEADERS = new Set([
  "رقم العملية", "رقم العميل", "المبلغ", "تغير النقاط",
  "النقاط الحالية", "الإنفاق المسجل", "المشتريات المؤهلة للولاء المسجلة",
  "المشتريات الإجمالية", "قيمة المشتريات المؤهلة للولاء",
  "مرتجعات المشتريات", "مرتجعات القيمة المؤهلة",
  "صافي المشتريات", "صافي القيمة المؤهلة",
  "إجمالي المبلغ المحصل", "المبالغ المحصلة المرتجعة",
  "صافي المبيعات الفعلية (من الفواتير المسجلة فقط)",
  "عدد المشتريات", "عدد عمليات الشراء",
  "متوسط قيمة الشراء", "متوسط قيمة الشراء المؤهلة",
  "الاستبدالات الإجمالية", "الاستبدالات المعكوسة",
  "صافي الاستبدال", "النقاط المكتسبة", "النقاط المكتسبة من المشتريات",
  "هدية التسجيل", "النقاط المستبدلة",
  "النقاط المستعادة", "النقاط المكتسبة المعكوسة", "صافي حركة النقاط",
  "النقاط الحالية المحتفظ بها", "عدد العملاء",
  "عدد القسائم الصادرة", "القيمة الاسمية للقسائم",
  "إصدار القسائم بقيمتها الاسمية", "قيمة القسائم المستخدمة",
  "قيمة القسائم المعادة", "النقاط المحولة", "القيمة الأصلية",
  "الرصيد المتبقي", "عملية الإصدار",
]);

const MONEY_HEADERS = new Set([
  "المبلغ", "الإنفاق المسجل", "المشتريات المؤهلة للولاء المسجلة",
  "المشتريات الإجمالية", "قيمة المشتريات المؤهلة للولاء",
  "مرتجعات المشتريات", "مرتجعات القيمة المؤهلة",
  "صافي المشتريات", "صافي القيمة المؤهلة",
  "إجمالي المبلغ المحصل", "المبالغ المحصلة المرتجعة",
  "صافي المبيعات الفعلية (من الفواتير المسجلة فقط)",
  "متوسط قيمة الشراء", "متوسط قيمة الشراء المؤهلة",
  "الاستبدالات الإجمالية", "الاستبدالات المعكوسة", "صافي الاستبدال",
  "القيمة الاسمية للقسائم", "إصدار القسائم بقيمتها الاسمية",
  "قيمة القسائم المستخدمة", "قيمة القسائم المعادة",
  "القيمة الأصلية", "الرصيد المتبقي",
]);

function xmlEscape(value) {
  return String(value ?? "").replace(/[&<>"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
  })[character]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

function columnName(index) {
  let number = index + 1;
  let output = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    output = String.fromCharCode(65 + remainder) + output;
    number = Math.floor((number - 1) / 26);
  }
  return output;
}

function numericValue(header, value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!NUMERIC_HEADERS.has(header)) return null;
  const text = String(value).trim();
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function makeCell(value, row, column, header, isHeader) {
  const reference = columnName(column) + row;
  if (isHeader) {
    return '<c r="' + reference + '" s="1" t="inlineStr"><is><t xml:space="preserve">' +
      xmlEscape(value) + "</t></is></c>";
  }

  const number = numericValue(header, value);
  if (number !== null) {
    const style = MONEY_HEADERS.has(header) || String(number).includes(".") ? 3 : 2;
    return '<c r="' + reference + '" s="' + style + '"><v>' + number + "</v></c>";
  }

  return '<c r="' + reference + '" t="inlineStr"><is><t xml:space="preserve">' +
    xmlEscape(value) + "</t></is></c>";
}

function makeSheetXml(headers, rows) {
  const columnCount = Math.max(1, headers.length);
  const lastColumn = columnName(columnCount - 1);
  const rowCount = rows.length + 1;
  const columnWidths = headers.map((header, index) => {
    const longest = Math.max(
      String(header ?? "").length,
      ...rows.slice(0, 80).map((row) => String(row[index] ?? "").length)
    );
    return Math.max(14, Math.min(34, Math.ceil(longest * 0.9)));
  });
  const cols = columnWidths.map((width, index) =>
    '<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + width + '" customWidth="1"/>'
  ).join("");

  const headerCells = headers.map((value, index) => makeCell(value, 1, index, headers[index], true)).join("");
  const dataRows = rows.map((values, rowIndex) => {
    const cells = headers.map((header, columnIndex) =>
      makeCell(values[columnIndex], rowIndex + 2, columnIndex, header, false)
    ).join("");
    return '<row r="' + (rowIndex + 2) + '" spans="1:' + columnCount + '">' + cells + "</row>";
  }).join("");

  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetViews><sheetView showGridLines="1" rightToLeft="1" workbookViewId="0"/></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="21"/><cols>' + cols + "</cols>" +
    '<sheetData><row r="1" spans="1:' + columnCount + '" ht="32" customHeight="1">' +
    headerCells + "</row>" + dataRows + "</sheetData>" +
    '<autoFilter ref="A1:' + lastColumn + rowCount + '"/>' +
    '<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>' +
    "</worksheet>";
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) {
    crc ^= bytes[index];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function joinBytes(parts) {
  const total = parts.reduce((size, part) => size + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function zipStored(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const checksum = crc32(data);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x0021, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x0021, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    central.set(name, 46);
    centralParts.push(central);
    localOffset += local.length + data.length;
  }

  const centralDirectory = joinBytes(centralParts);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralDirectory.length, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  return joinBytes([...localParts, centralDirectory, end]);
}

export function toXlsx(headers, rows) {
  const safeHeaders = Array.isArray(headers) ? headers : [];
  const safeRows = Array.isArray(rows) ? rows : [];
  const types = [
    {
      name: "[Content_Types].xml",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/workbook.xml",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<bookViews><workbookView activeTab="0"/></bookViews>' +
        '<sheets><sheet name="التقرير" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/styles.xml",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>' +
        '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font>' +
        '<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF251A12"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
        '<border><left style="thin"><color rgb="FFD6C6AE"/></left><right style="thin"><color rgb="FFD6C6AE"/></right>' +
        '<top style="thin"><color rgb="FFD6C6AE"/></top><bottom style="thin"><color rgb="FFD6C6AE"/></bottom><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
        '<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>' +
        '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    },
    { name: "xl/worksheets/sheet1.xml", content: makeSheetXml(safeHeaders, safeRows) },
  ];
  return zipStored(types);
}
