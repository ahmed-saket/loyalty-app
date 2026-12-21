(() => {
  const PAGE_WIDTH = 1440;
  const PAGE_HEIGHT = 1018;
  const MARGIN = 54;
  const ROWS_PER_PAGE = 27;
  const encoder = new TextEncoder();

  function textBytes(value) {
    return encoder.encode(value);
  }

  function join(parts) {
    const size = parts.reduce((total, part) => total + part.length, 0);
    const output = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }

  function wrapText(context, value, width, maximumLines = 2) {
    const text = String(value === null || value === undefined ? "" : value).replace(/\s+/g, " ").trim();
    if (!text) return [""];
    const words = text.split(" ");
    const lines = [];
    let line = "";

    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (context.measureText(candidate).width <= width || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
      if (lines.length === maximumLines) break;
    }
    if (line && lines.length < maximumLines) lines.push(line);

    const consumed = lines.join(" ").length;
    if (consumed < text.length && lines.length) {
      let last = lines[lines.length - 1];
      while (last && context.measureText(last + "…").width > width) last = last.slice(0, -1);
      lines[lines.length - 1] = last + "…";
    }
    return lines.slice(0, maximumLines);
  }

  function columnWidths(headers, rows, availableWidth) {
    const weights = headers.map((header, index) => {
      const longest = Math.max(
        String(header || "").length,
        ...rows.slice(0, 100).map((row) => String(row[index] ?? "").length)
      );
      return Math.max(5, Math.min(20, longest));
    });
    const total = weights.reduce((sum, value) => sum + value, 0) || 1;
    return weights.map((weight) => availableWidth * weight / total);
  }

  function drawPage(context, headers, rows, details, pageNumber, pageCount) {
    const width = PAGE_WIDTH - MARGIN * 2;
    context.fillStyle = "#fffdf9";
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);

    context.direction = "rtl";
    context.textAlign = "right";
    context.fillStyle = "#251a12";
    context.font = "bold 34px Arial, Tahoma, sans-serif";
    context.fillText("نفائس الدار", PAGE_WIDTH - MARGIN, 62);
    context.fillStyle = "#936b3c";
    context.font = "bold 23px Arial, Tahoma, sans-serif";
    context.fillText(details.title || "تقرير البرنامج", PAGE_WIDTH - MARGIN, 105);

    context.fillStyle = "#766858";
    context.font = "17px Arial, Tahoma, sans-serif";
    const generated = details.generatedAt
      ? new Date(details.generatedAt).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" })
      : new Date().toLocaleDateString("ar");
    context.fillText("تاريخ الإنشاء: " + generated, MARGIN + 320, 105);
    context.fillStyle = "#c7a56a";
    context.fillRect(MARGIN, 126, width, 3);

    const headerY = 158;
    const headerHeight = 54;
    const rowHeight = 27;
    const widths = columnWidths(headers, rows, width);
    context.font = headers.length > 8
      ? "bold 14px Arial, Tahoma, sans-serif"
      : "bold 16px Arial, Tahoma, sans-serif";

    let right = PAGE_WIDTH - MARGIN;
    for (let index = 0; index < headers.length; index++) {
      const cellWidth = widths[index];
      const left = right - cellWidth;
      context.fillStyle = "#251a12";
      context.fillRect(left, headerY, cellWidth, headerHeight);
      context.strokeStyle = "#d6c6ae";
      context.strokeRect(left, headerY, cellWidth, headerHeight);
      context.fillStyle = "#fffdf9";
      const lines = wrapText(context, headers[index], cellWidth - 14, 2);
      const firstY = lines.length === 1 ? headerY + 33 : headerY + 22;
      lines.forEach((line, lineIndex) => context.fillText(line, right - 8, firstY + lineIndex * 19));
      right = left;
    }

    context.font = headers.length > 8
      ? "13px Arial, Tahoma, sans-serif"
      : "15px Arial, Tahoma, sans-serif";
    rows.forEach((row, rowIndex) => {
      const top = headerY + headerHeight + rowIndex * rowHeight;
      let cellRight = PAGE_WIDTH - MARGIN;
      for (let column = 0; column < headers.length; column++) {
        const cellWidth = widths[column];
        const left = cellRight - cellWidth;
        context.fillStyle = rowIndex % 2 === 0 ? "#f5f1e9" : "#ffffff";
        context.fillRect(left, top, cellWidth, rowHeight);
        context.strokeStyle = "#e4dacb";
        context.strokeRect(left, top, cellWidth, rowHeight);
        context.fillStyle = "#30271f";
        const lines = wrapText(context, row[column], cellWidth - 14, 2);
        const baseline = lines.length === 1 ? top + 18 : top + 12;
        lines.forEach((line, lineIndex) => context.fillText(line, cellRight - 7, baseline + lineIndex * 13));
        cellRight = left;
      }
    });

    const footerY = PAGE_HEIGHT - 34;
    context.fillStyle = "#9b8c79";
    context.font = "14px Arial, Tahoma, sans-serif";
    context.textAlign = "left";
    context.direction = "ltr";
    context.fillText("Nafais Al-Daar  •  " + pageNumber + " / " + pageCount, MARGIN, footerY);
  }

  async function canvasJpeg(headers, rows, details, pageNumber, pageCount) {
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_WIDTH;
    canvas.height = PAGE_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر إنشاء صفحة PDF على هذا الجهاز.");
    drawPage(context, headers, rows, details, pageNumber, pageCount);

    const blob = await new Promise((resolve, reject) => {
      if (typeof canvas.toBlob !== "function") {
        reject(new Error("المتصفح لا يدعم إنشاء صفحات PDF."));
        return;
      }
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("تعذر تجهيز صفحة PDF.")),
        "image/jpeg", 0.68);
    });
    return new Uint8Array(await blob.arrayBuffer());
  }

  function buildPdf(images) {
    const objects = [];
    const pageIds = images.map((_, index) => 3 + index * 3);
    objects[1] = textBytes("<< /Type /Catalog /Pages 2 0 R >>");
    objects[2] = textBytes("<< /Type /Pages /Count " + images.length +
      " /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] >>");

    images.forEach((image, index) => {
      const pageId = pageIds[index];
      const imageId = pageId + 1;
      const contentId = pageId + 2;
      objects[pageId] = textBytes(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] " +
        "/Resources << /XObject << /Im0 " + imageId + " 0 R >> >> " +
        "/Contents " + contentId + " 0 R >>"
      );
      objects[imageId] = join([
        textBytes("<< /Type /XObject /Subtype /Image /Width " + PAGE_WIDTH +
          " /Height " + PAGE_HEIGHT + " /ColorSpace /DeviceRGB /BitsPerComponent 8 " +
          "/Filter /DCTDecode /Length " + image.length + " >>\nstream\n"),
        image,
        textBytes("\nendstream"),
      ]);
      const stream = "q 841.89 0 0 595.28 0 0 cm /Im0 Do Q\n";
      const streamBytes = textBytes(stream);
      objects[contentId] = join([
        textBytes("<< /Length " + streamBytes.length + " >>\nstream\n"),
        streamBytes,
        textBytes("endstream")
      ]);
    });

    const parts = [new Uint8Array([37,80,68,70,45,49,46,52,10,37,226,227,207,211,10])];
    const offsets = [0];
    let position = parts[0].length;
    for (let id = 1; id < objects.length; id++) {
      const prefix = textBytes(id + " 0 obj\n");
      const suffix = textBytes("\nendobj\n");
      offsets[id] = position;
      parts.push(prefix, objects[id], suffix);
      position += prefix.length + objects[id].length + suffix.length;
    }

    const xrefOffset = position;
    let xref = "xref\n0 " + objects.length + "\n0000000000 65535 f \n";
    for (let id = 1; id < objects.length; id++) {
      xref += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
    }
    const trailer = "trailer\n<< /Size " + objects.length + " /Root 1 0 R >>\n" +
      "startxref\n" + xrefOffset + "\n%%EOF";
    parts.push(textBytes(xref + trailer));
    return new Blob(parts, { type: "application/pdf" });
  }

  async function createPdfBlob(report) {
    const headers = Array.isArray(report.headers) ? report.headers : [];
    const rows = Array.isArray(report.rows) ? report.rows : [];
    const details = { title: String(report.title || "تقرير نفائس الدار"), generatedAt: report.generated_at };
    const pageCount = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
    const images = [];
    for (let page = 0; page < pageCount; page++) {
      const pageRows = rows.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE);
      images.push(await canvasJpeg(headers, pageRows, details, page + 1, pageCount));
    }
    return buildPdf(images);
  }

  window.NafaisReportExport = Object.freeze({ createPdfBlob });
})();
