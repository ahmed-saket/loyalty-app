export function qrEncoderScriptBlock() {
  return `
    function generateRealQrMatrix(text) {
      const VERSIONS = [
        { v: 1, size: 21, dataCw: 19, ecCw: 7, maxBytes: 17, align: [] },
        { v: 2, size: 25, dataCw: 34, ecCw: 10, maxBytes: 32, align: [6, 18] },
        { v: 3, size: 29, dataCw: 55, ecCw: 15, maxBytes: 53, align: [6, 22] },
        { v: 4, size: 33, dataCw: 80, ecCw: 20, maxBytes: 78, align: [6, 26] },
        { v: 5, size: 37, dataCw: 108, ecCw: 26, maxBytes: 106, align: [6, 30] },
      ];

      const rawBytes = Array.from(new TextEncoder().encode(String(text || "")));
      const spec = VERSIONS.find((item) => rawBytes.length <= item.maxBytes) || VERSIONS[VERSIONS.length - 1];
      const bytes = rawBytes.slice(0, spec.maxBytes);
      const N = spec.size;

      // Byte mode bit stream (ISO/IEC 18004)
      const dataBits = [];
      function pushBits(val, len) {
        for (let b = len - 1; b >= 0; b--) dataBits.push(((val >>> b) & 1) === 1);
      }
      pushBits(0b0100, 4);
      pushBits(bytes.length, 8);
      for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

      const maxDataBits = spec.dataCw * 8;
      const termLen = Math.min(4, maxDataBits - dataBits.length);
      for (let i = 0; i < termLen; i++) dataBits.push(false);
      while (dataBits.length % 8 !== 0) dataBits.push(false);

      const dataCw = [];
      for (let i = 0; i < dataBits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) {
          byte = (byte << 1) | (dataBits[i + b] ? 1 : 0);
        }
        dataCw.push(byte);
      }
      const padBytes = [0xec, 0x11];
      let pIdx = 0;
      while (dataCw.length < spec.dataCw) {
        dataCw.push(padBytes[pIdx % 2]);
        pIdx++;
      }

      // GF(256) with primitive polynomial 0x11d
      const exp = new Array(256);
      const log = new Array(256);
      let x = 1;
      for (let i = 0; i < 255; i++) {
        exp[i] = x;
        log[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
      }
      exp[255] = exp[0];

      function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return exp[(log[a] + log[b]) % 255];
      }

      let gen = [1];
      for (let i = 0; i < spec.ecCw; i++) {
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) {
          next[j] ^= gen[j];
          next[j + 1] ^= gfMul(gen[j], exp[i]);
        }
        gen = next;
      }

      const ecc = new Array(spec.ecCw).fill(0);
      for (let i = 0; i < dataCw.length; i++) {
        const factor = dataCw[i] ^ ecc[0];
        for (let j = 0; j < spec.ecCw - 1; j++) ecc[j] = ecc[j + 1];
        ecc[spec.ecCw - 1] = 0;
        for (let j = 0; j < spec.ecCw; j++) {
          ecc[j] ^= gfMul(gen[j + 1], factor);
        }
      }

      const bits = [];
      dataCw.concat(ecc).forEach((cw) => {
        for (let b = 7; b >= 0; b--) bits.push(((cw >>> b) & 1) === 1);
      });

      const baseGrid = Array.from({ length: N }, () => Array(N).fill(false));
      const reserved = Array.from({ length: N }, () => Array(N).fill(false));

      function drawFinder(r0, c0) {
        for (let r = -1; r <= 7; r++) {
          for (let c = -1; c <= 7; c++) {
            const rr = r0 + r, cc = c0 + c;
            if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
            const border = r === -1 || r === 7 || c === -1 || c === 7;
            const outer = r === 0 || r === 6 || c === 0 || c === 6;
            const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            baseGrid[rr][cc] = !border && (outer || inner);
            reserved[rr][cc] = true;
          }
        }
      }
      drawFinder(0, 0);
      drawFinder(0, N - 7);
      drawFinder(N - 7, 0);

      for (let i = 0; i < spec.align.length; i++) {
        for (let j = 0; j < spec.align.length; j++) {
          const cr = spec.align[i], cc = spec.align[j];
          if (reserved[cr][cc]) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              baseGrid[cr + dr][cc + dc] = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
              reserved[cr + dr][cc + dc] = true;
            }
          }
        }
      }

      for (let i = 8; i < N - 8; i++) {
        const val = i % 2 === 0;
        if (!reserved[6][i]) { baseGrid[6][i] = val; reserved[6][i] = true; }
        if (!reserved[i][6]) { baseGrid[i][6] = val; reserved[i][6] = true; }
      }

      // Dark module at (4*version + 9, 8)
      baseGrid[4 * spec.v + 9][8] = true;
      reserved[4 * spec.v + 9][8] = true;

      for (let i = 0; i < 9; i++) {
        reserved[8][i] = true;
        reserved[i][8] = true;
      }
      for (let i = 0; i < 8; i++) {
        reserved[8][N - 1 - i] = true;
        reserved[N - 1 - i][8] = true;
      }

      function computeFormatBits(mask) {
        const fmtData = (1 << 3) | mask; // EC Level L = 01
        let rem = fmtData << 10;
        const poly = 0x537;
        for (let bit = 14; bit >= 10; bit--) {
          if ((rem >>> bit) & 1) rem ^= poly << (bit - 10);
        }
        const raw = ((fmtData << 10) | rem) ^ 0x5412;
        const out = [];
        for (let i = 14; i >= 0; i--) out.push(((raw >>> i) & 1) === 1);
        return out;
      }

      function maskPredicate(mask, r, c) {
        switch (mask) {
          case 0: return (r + c) % 2 === 0;
          case 1: return r % 2 === 0;
          case 2: return c % 3 === 0;
          case 3: return (r + c) % 3 === 0;
          case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
          case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
          default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        }
      }

      function buildMaskedGrid(mask) {
        const g = baseGrid.map((row) => row.slice());
        let bitIdx = 0;
        let upward = true;
        for (let col = N - 1; col >= 1; col -= 2) {
          if (col === 6) col = 5;
          for (let step = 0; step < N; step++) {
            const row = upward ? (N - 1 - step) : step;
            for (let d = 0; d < 2; d++) {
              const c = col - d;
              if (!reserved[row][c]) {
                const rawBit = bitIdx < bits.length ? bits[bitIdx++] : false;
                g[row][c] = maskPredicate(mask, row, c) ? !rawBit : rawBit;
              }
            }
          }
          upward = !upward;
        }

        const fmtBits = computeFormatBits(mask);
        const tlCoords = [
          [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
          [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]
        ];
        for (let i = 0; i < 15; i++) {
          g[tlCoords[i][0]][tlCoords[i][1]] = fmtBits[i];
        }
        for (let i = 0; i < 7; i++) {
          g[N - 1 - i][8] = fmtBits[i];
        }
        for (let i = 7; i < 15; i++) {
          g[8][N - 15 + i] = fmtBits[i];
        }
        return g;
      }

      function penaltyScore(g) {
        let score = 0;
        for (let r = 0; r < N; r++) {
          let runColor = g[r][0], runLen = 1;
          for (let c = 1; c < N; c++) {
            if (g[r][c] === runColor) {
              runLen++;
            } else {
              if (runLen >= 5) score += 3 + (runLen - 5);
              runColor = g[r][c];
              runLen = 1;
            }
          }
          if (runLen >= 5) score += 3 + (runLen - 5);
        }
        for (let c = 0; c < N; c++) {
          let runColor = g[0][c], runLen = 1;
          for (let r = 1; r < N; r++) {
            if (g[r][c] === runColor) {
              runLen++;
            } else {
              if (runLen >= 5) score += 3 + (runLen - 5);
              runColor = g[r][c];
              runLen = 1;
            }
          }
          if (runLen >= 5) score += 3 + (runLen - 5);
        }
        for (let r = 0; r < N - 1; r++) {
          for (let c = 0; c < N - 1; c++) {
            const v = g[r][c];
            if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) score += 3;
          }
        }
        const patA = [true, false, true, true, true, false, true, false, false, false, false];
        const patB = [false, false, false, false, true, false, true, true, true, false, true];
        for (let r = 0; r < N; r++) {
          for (let c = 0; c <= N - 11; c++) {
            let mA = true, mB = true;
            for (let k = 0; k < 11; k++) {
              if (g[r][c + k] !== patA[k]) mA = false;
              if (g[r][c + k] !== patB[k]) mB = false;
            }
            if (mA) score += 40;
            if (mB) score += 40;
          }
        }
        for (let c = 0; c < N; c++) {
          for (let r = 0; r <= N - 11; r++) {
            let mA = true, mB = true;
            for (let k = 0; k < 11; k++) {
              if (g[r + k][c] !== patA[k]) mA = false;
              if (g[r + k][c] !== patB[k]) mB = false;
            }
            if (mA) score += 40;
            if (mB) score += 40;
          }
        }
        let dark = 0;
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) if (g[r][c]) dark++;
        }
        const pct = (dark * 100) / (N * N);
        score += Math.floor(Math.abs(pct - 50) / 5) * 10;
        return score;
      }

      let bestGrid = null;
      let bestScore = Infinity;
      for (let m = 0; m < 8; m++) {
        const candidate = buildMaskedGrid(m);
        const s = penaltyScore(candidate);
        if (s < bestScore) {
          bestScore = s;
          bestGrid = candidate;
        }
      }

      return { grid: bestGrid, size: N };
    }

    function buildQrSvg(text, pxSize = 180) {
      const { grid, size } = generateRealQrMatrix(text);
      const pad = 4;
      const total = size + pad * 2;
      let rects = "";
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (grid[r][c]) {
            rects += '<rect x="' + (c + pad) + '" y="' + (r + pad) + '" width="1" height="1" fill="#1f1d1a"/>';
          }
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" width="' + pxSize + '" height="' + pxSize + '" shape-rendering="crispEdges"><rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' + rects + '</svg>';
    }

    function downloadQrSvg(svgMarkup, filename) {
      const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "nafaes-qr.svg";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  `;
}

