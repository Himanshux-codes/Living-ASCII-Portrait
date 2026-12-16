/**
 * ascii-engine.js
 * High-precision photographic ASCII portrait sampler, edge analyzer,
 * and HiDPI glyph-atlas builder.
 */
(function (global) {
  'use strict';

  // Ordered loosely from sparse/delicate punctuation to dense high-luminance symbols.
  // Calibrated dynamically at runtime by measuring rendered pixel ink coverage.
  const RAW_GLYPHS = [
    '.', ',', '`', "'", ':', ';', '-', '_', '~', '^', '"',
    '!', '*', '+', '=', '<', '>', '?', '|', '/', '\\', '(', ')',
    '[', ']', '{', '}', 'i', 'l', 'r', 'c', 'v', 'x', 'z',
    'o', 'a', 'e', 's', 'n', 'u', 'k', 'h', 'd', 'p', 'q', 'b',
    '0', 'O', 'Q', 'X', 'N', 'M', 'W', '&', '%', '$', '#', '@'
  ];

  const FONT_FAMILY = '"JetBrains Mono", "SF Mono", "Cascadia Mono", "Consolas", "Courier New", monospace';

  /**
   * Calibrate glyphs by actual rendered pixel density on an offscreen canvas.
   * Ensures smooth monotonic brightness progression on the user's exact OS font.
   */
  function calibrateGlyphRamp() {
    const size = 28;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = `500 ${size * 0.78}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const measured = RAW_GLYPHS.map((ch) => {
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ch, size / 2, size / 2);
      const data = ctx.getImageData(0, 0, size, size).data;
      let ink = 0;
      for (let i = 3; i < data.length; i += 4) {
        ink += data[i];
      }
      return { ch, ink };
    });

    // Deduplicate identical ink weights slightly while keeping directional glyphs available
    measured.sort((a, b) => a.ink - b.ink);

    // Ensure strict non-empty glyphs
    return measured.map((m) => m.ch);
  }

  /**
   * Build a supersampled pure-white glyph sprite atlas for ultra-fast 60fps rendering.
   * Includes a small bleed margin around each cell so wide symbols (@, M, W) never clip.
   */
  function buildGlyphAtlas(glyphs, cellW, cellH, dpr) {
    const scale = Math.max(2, Math.min(3, dpr * 1.75));
    const bleed = 1.5; // logical px bleed around sprite
    const bleedPx = Math.ceil(bleed * scale);
    const spriteW = Math.ceil(cellW * scale) + bleedPx * 2;
    const spriteH = Math.ceil(cellH * scale) + bleedPx * 2;
    const padding = Math.ceil(2 * scale);
    const slotW = spriteW + padding * 2;
    const slotH = spriteH + padding * 2;

    const cols = 12;
    const rows = Math.ceil(glyphs.length / cols);

    const atlas = document.createElement('canvas');
    atlas.width = cols * slotW;
    atlas.height = rows * slotH;

    const ctx = atlas.getContext('2d');
    const fontSize = cellH * 1.02 * scale;
    ctx.font = `500 ${fontSize.toFixed(2)}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const glyphMap = new Map();
    const rects = new Array(glyphs.length);

    for (let i = 0; i < glyphs.length; i++) {
      const gx = i % cols;
      const gy = Math.floor(i / cols);
      const x = gx * slotW;
      const y = gy * slotH;
      ctx.fillText(glyphs[i], x + slotW / 2, y + slotH / 2 + scale * 0.3);

      rects[i] = {
        sx: x + padding,
        sy: y + padding,
        sw: spriteW,
        sh: spriteH
      };
      glyphMap.set(glyphs[i], i);
    }

    return {
      atlas,
      rects,
      glyphMap,
      scale,
      bleed,
      drawW: cellW + bleed * 2,
      drawH: cellH + bleed * 2
    };
  }

  /**
   * Measure true monospace character aspect ratio (advanceWidth / fontSize).
   */
  function measureGlyphAspect() {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const testSize = 40;
    ctx.font = `500 ${testSize}px ${FONT_FAMILY}`;
    const m = ctx.measureText('MMMMMMMMMM');
    const ratio = (m.width / 10) / testSize;
    return Math.max(0.52, Math.min(0.66, ratio || 0.6));
  }

  /**
   * Multi-step anti-aliased downsample of any HTMLImageElement/Canvas into target grid (cols x rows).
   */
  function sampleImageToGrid(img, cols, rows) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    // Step-down intermediate canvas for clean anti-aliasing without moire
    let curSource = img;
    let curW = srcW;
    let curH = srcH;

    const stepCanvas = document.createElement('canvas');
    const stepCtx = stepCanvas.getContext('2d');

    while (curW > cols * 2.2 && curH > rows * 2.2) {
      const nextW = Math.max(cols, Math.round(curW * 0.5));
      const nextH = Math.max(rows, Math.round(curH * 0.5));
      stepCanvas.width = nextW;
      stepCanvas.height = nextH;
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(curSource, 0, 0, nextW, nextH);

      // Copy into an offscreen buffer if more steps remain
      if (nextW > cols * 2.2 && nextH > rows * 2.2) {
        const clone = document.createElement('canvas');
        clone.width = nextW;
        clone.height = nextH;
        clone.getContext('2d').drawImage(stepCanvas, 0, 0);
        curSource = clone;
      } else {
        curSource = stepCanvas;
      }
      curW = nextW;
      curH = nextH;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = cols;
    outCanvas.height = rows;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(curSource, 0, 0, cols, rows);

    return outCtx.getImageData(0, 0, cols, rows).data;
  }

  /**
   * Compute a soft subject mask [0..1] when a portrait has a bright/daylight backdrop
   * so the person emerges cleanly out of pure black without a bright background box.
   * Returns null if the image already has a dark backdrop.
   */
  function computeSubjectMask(rgba, rawLum, cols, rows) {
    const total = cols * rows;
    const rawR = new Float32Array(total);
    const rawG = new Float32Array(total);
    const rawB = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      rawR[i] = rgba[idx] / 255;
      rawG[i] = rgba[idx + 1] / 255;
      rawB[i] = rgba[idx + 2] / 255;
    }

    // Sample outer top & upper-side perimeter to detect bright backdrop
    const borderLums = [];
    const sideLimit = Math.floor(rows * 0.75);
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < Math.min(2, rows); y++) {
        borderLums.push(rawLum[y * cols + x]);
      }
    }
    for (let y = 2; y < sideLimit; y++) {
      borderLums.push(rawLum[y * cols], rawLum[y * cols + (cols - 1)]);
    }

    borderLums.sort((a, b) => a - b);
    const medianBorderLum = borderLums[Math.floor(borderLums.length * 0.5)] || 0;

    // Dark/chiaroscuro studio backdrops need no masking
    if (medianBorderLum < 0.30) {
      return null;
    }

    // Normalized RGB Sobel edge magnitude [~0..1] for edge-stopping geodesic flood
    const rgbEdge = new Float32Array(total);
    for (let y = 0; y < rows; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(rows - 1, y + 1);
      for (let x = 0; x < cols; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);

        const tl = ym * cols + xm, tc = ym * cols + x, tr = ym * cols + xp;
        const ml = y  * cols + xm,                      mr = y  * cols + xp;
        const bl = yp * cols + xm, bc = yp * cols + x, br = yp * cols + xp;

        const gxR = -rawR[tl] - 2 * rawR[ml] - rawR[bl] + rawR[tr] + 2 * rawR[mr] + rawR[br];
        const gyR = -rawR[tl] - 2 * rawR[tc] - rawR[tr] + rawR[bl] + 2 * rawR[bc] + rawR[br];
        const gxG = -rawG[tl] - 2 * rawG[ml] - rawG[bl] + rawG[tr] + 2 * rawG[mr] + rawG[br];
        const gyG = -rawG[tl] - 2 * rawG[tc] - rawG[tr] + rawG[bl] + 2 * rawG[bc] + rawG[br];
        const gxB = -rawB[tl] - 2 * rawB[ml] - rawB[bl] + rawB[tr] + 2 * rawB[mr] + rawB[br];
        const gyB = -rawB[tl] - 2 * rawB[tc] - rawB[tr] + rawB[bl] + 2 * rawB[bc] + rawB[br];

        rgbEdge[y * cols + x] = Math.max(
          Math.hypot(gxR, gyR),
          Math.hypot(gxG, gyG),
          Math.hypot(gxB, gyB)
        ) / 6;
      }
    }

    // Min-heap Dijkstra from bright/smooth outer border pixels
    const dist = new Float32Array(total);
    dist.fill(1e9);

    const heapIdx = new Int32Array(total * 2);
    const heapDist = new Float32Array(total * 2);
    let heapSize = 0;

    function pushHeap(idx, d) {
      let pos = heapSize++;
      heapIdx[pos] = idx;
      heapDist[pos] = d;
      while (pos > 0) {
        const parent = (pos - 1) >> 1;
        if (heapDist[parent] <= heapDist[pos]) break;
        const ti = heapIdx[parent], td = heapDist[parent];
        heapIdx[parent] = heapIdx[pos];
        heapDist[parent] = heapDist[pos];
        heapIdx[pos] = ti;
        heapDist[pos] = td;
        pos = parent;
      }
    }

    function popHeap() {
      const topIdx = heapIdx[0];
      const topD = heapDist[0];
      heapSize--;
      if (heapSize > 0) {
        heapIdx[0] = heapIdx[heapSize];
        heapDist[0] = heapDist[heapSize];
        let pos = 0;
        while (true) {
          const l = pos * 2 + 1;
          const r = l + 1;
          let smallest = pos;
          if (l < heapSize && heapDist[l] < heapDist[smallest]) smallest = l;
          if (r < heapSize && heapDist[r] < heapDist[smallest]) smallest = r;
          if (smallest === pos) break;
          const ti = heapIdx[pos], td = heapDist[pos];
          heapIdx[pos] = heapIdx[smallest];
          heapDist[pos] = heapDist[smallest];
          heapIdx[smallest] = ti;
          heapDist[smallest] = td;
          pos = smallest;
        }
      }
      return { idx: topIdx, d: topD };
    }

    // Seed outer top & upper-side bright/smooth perimeter pixels
    for (let x = 0; x < cols; x++) {
      const idx = x;
      if (rawLum[idx] > 0.45 && rgbEdge[idx] < 0.14) {
        dist[idx] = 0;
        pushHeap(idx, 0);
      }
    }
    for (let y = 1; y < Math.floor(rows * 0.88); y++) {
      const lIdx = y * cols;
      if (rawLum[lIdx] > 0.45 && rgbEdge[lIdx] < 0.14) {
        dist[lIdx] = 0;
        pushHeap(lIdx, 0);
      }
      const rIdx = y * cols + (cols - 1);
      if (rawLum[rIdx] > 0.45 && rgbEdge[rIdx] < 0.14) {
        dist[rIdx] = 0;
        pushHeap(rIdx, 0);
      }
    }

    const dx4 = [-1, 1, 0, 0];
    const dy4 = [0, 0, -1, 1];

    while (heapSize > 0) {
      const { idx, d } = popHeap();
      if (d > dist[idx]) continue;

      const x = idx % cols;
      const y = (idx - x) / cols;

      for (let k = 0; k < 4; k++) {
        const nxPos = x + dx4[k];
        const nyPos = y + dy4[k];
        if (nxPos < 0 || nxPos >= cols || nyPos < 0 || nyPos >= rows) continue;

        const nIdx = nyPos * cols + nxPos;
        const dr = rawR[nIdx] - rawR[idx];
        const dg = rawG[nIdx] - rawG[idx];
        const db = rawB[nIdx] - rawB[idx];
        const colorStep = Math.sqrt(dr * dr + dg * dg + db * db);
        const edgeVal = rgbEdge[nIdx];

        const normX = (nxPos / (cols - 1)) * 2 - 1;
        const normY = (nyPos / (rows - 1)) * 2 - 1;
        const inCore = (normX * normX) / (0.46 * 0.46) + ((normY + 0.04) * (normY + 0.04)) / (0.56 * 0.56) < 1;

        // Near-zero cost across smooth bokeh gradients; steep barrier across silhouette edges & dark hair/clothing
        let step = 0.0002;
        if (colorStep > 0.045) step += (colorStep - 0.045) * 4.2;
        if (edgeVal > 0.075) step += (edgeVal - 0.075) * 4.8;
        if (rawLum[nIdx] < 0.45) step += (0.45 - rawLum[nIdx]) * 2.8;
        if (inCore) step += 0.35;

        const nd = d + step;
        if (nd < dist[nIdx]) {
          dist[nIdx] = nd;
          pushHeap(nIdx, nd);
        }
      }
    }

    // Convert geodesic distance to soft [0..1] subject mask
    let mask = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const t = Math.max(0, Math.min(1, (dist[i] - 0.14) / 0.28));
      mask[i] = t * t * (3 - 2 * t);
    }

    // Gentle 2-pass smoothing so hair & shoulder silhouettes blend softly into black
    const temp = new Float32Array(total);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < rows; y++) {
        const ym = Math.max(0, y - 1);
        const yp = Math.min(rows - 1, y + 1);
        for (let x = 0; x < cols; x++) {
          const xm = Math.max(0, x - 1);
          const xp = Math.min(cols - 1, x + 1);
          temp[y * cols + x] = (
            mask[ym * cols + xm] + mask[ym * cols + x] * 2 + mask[ym * cols + xp] +
            mask[y  * cols + xm] * 2 + mask[y  * cols + x] * 4 + mask[y  * cols + xp] * 2 +
            mask[yp * cols + xm] + mask[yp * cols + x] * 2 + mask[yp * cols + xp]
          ) / 16;
        }
      }
      mask.set(temp);
    }

    return mask;
  }

  /**
   * Convert an image into a rich structured ASCII portrait representation.
   * Computes normalized luminance, unsharp detail enhancement, Sobel directional edges,
   * center-weighted focal point, and per-cell particle attributes.
   */
  function buildPortraitField(img, viewportW, viewportH, calibratedRamp, glyphMap) {
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    const imgAspect = imgW / imgH;

    // Portrait should occupy most of the screen with breathing margin
    const maxW = viewportW * 0.90;
    const maxH = viewportH * 0.88;

    let boxW, boxH;
    if (maxW / maxH > imgAspect) {
      boxH = maxH;
      boxW = boxH * imgAspect;
    } else {
      boxW = maxW;
      boxH = boxW / imgAspect;
    }

    const glyphAspect = measureGlyphAspect();

    // Target crisp legible ASCII size (~7.4px - 8.4px cell height) so every glyph is recognizable
    const targetRows = Math.max(84, Math.min(145, Math.round(boxH / 7.4)));
    const cellH = boxH / targetRows;
    const cellW = cellH * glyphAspect;
    const cols = Math.max(54, Math.round(boxW / cellW));
    const rows = targetRows;

    // Recompute exact centered box dimensions
    const totalW = cols * cellW;
    const totalH = rows * cellH;
    const originX = (viewportW - totalW) * 0.5;
    const originY = (viewportH - totalH) * 0.5;

    const rgba = sampleImageToGrid(img, cols, rows);
    const total = cols * rows;
    const rawLum = new Float32Array(total);

    // 1. Perceptual Rec.709 luminance
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = rgba[idx + 3] / 255;
      rawLum[i] = (0.2126 * rgba[idx] + 0.7152 * rgba[idx + 1] + 0.0722 * rgba[idx + 2]) / 255 * a;
    }

    // Detect bright daylight backdrop & isolate subject softly onto pure black
    const subjectMask = computeSubjectMask(rgba, rawLum, cols, rows);
    const hasBrightBackdrop = subjectMask !== null;

    const hist = new Uint32Array(256);
    let histCount = 0;
    for (let i = 0; i < total; i++) {
      if (hasBrightBackdrop && subjectMask[i] < 0.45) continue;
      const bin = Math.max(0, Math.min(255, Math.round(rawLum[i] * 255)));
      hist[bin]++;
      histCount++;
    }
    if (histCount < total * 0.08) {
      hist.fill(0);
      histCount = total;
      for (let i = 0; i < total; i++) {
        const bin = Math.max(0, Math.min(255, Math.round(rawLum[i] * 255)));
        hist[bin]++;
      }
    }

    // 2. Robust percentile normalization (ignore extreme outliers)
    let acc = 0;
    let pLow = 0;
    let pHigh = 1;
    const lowTarget = histCount * (hasBrightBackdrop ? 0.025 : 0.04);
    const highTarget = histCount * 0.988;
    let foundLow = false;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (!foundLow && acc >= lowTarget) {
        pLow = b / 255;
        foundLow = true;
      }
      if (acc >= highTarget) {
        pHigh = b / 255;
        break;
      }
    }
    const lumSpan = Math.max(0.14, pHigh - pLow);

    const normLum = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      let v = (rawLum[i] - pLow) / lumSpan;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      if (hasBrightBackdrop) {
        // Lift dark hair/beard/shirt midtones gently so fine features read crisply on black
        v = Math.pow(v, 0.78) * 0.78 + (v * v * (3 - 2 * v)) * 0.22;
      } else {
        // Gentle cinematic contrast S-curve preserving midtone facial gradations
        v = v * v * (3 - 2 * v) * 0.35 + Math.pow(v, 0.92) * 0.65;
      }
      normLum[i] = v;
    }

    // 3. 3x3 Gaussian blur for unsharp masking (enhances eyes, eyelashes, nose, hair strands)
    const blurred = new Float32Array(total);
    for (let y = 0; y < rows; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(rows - 1, y + 1);
      for (let x = 0; x < cols; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);
        const sum =
          normLum[ym * cols + xm] * 1 + normLum[ym * cols + x] * 2 + normLum[ym * cols + xp] * 1 +
          normLum[y  * cols + xm] * 2 + normLum[y  * cols + x] * 4 + normLum[y  * cols + xp] * 2 +
          normLum[yp * cols + xm] * 1 + normLum[yp * cols + x] * 2 + normLum[yp * cols + xp] * 1;
        blurred[y * cols + x] = sum / 16;
      }
    }

    // 4. Sobel directional gradient + unsharp detail + soft outer edge vignette
    const rampLen = calibratedRamp.length;
    const edgeThreshold = 0.34;

    const dirGlyphs = {
      vert: glyphMap.get('|') ?? 0,
      horiz: glyphMap.get('-') ?? 0,
      diag1: glyphMap.get('/') ?? 0,
      diag2: glyphMap.get('\\') ?? 0
    };

    // Estimate bright-center-of-mass in upper-middle half for camera zoom focus (eyes/face)
    let focusWeightSum = 0;
    let focusXSum = 0;
    let focusYSum = 0;

    const activeCells = [];

    for (let y = 0; y < rows; y++) {
      const ny = (y / (rows - 1)) * 2 - 1; // -1..1
      const ym = Math.max(0, y - 1);
      const yp = Math.min(rows - 1, y + 1);

      for (let x = 0; x < cols; x++) {
        const nx = (x / (cols - 1)) * 2 - 1; // -1..1
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);

        const idx = y * cols + x;
        const base = normLum[idx];
        const detail = base - blurred[idx];
        let v = base + detail * (hasBrightBackdrop ? 1.05 : 0.72);

        if (hasBrightBackdrop) {
          const m = subjectMask[idx];
          // Highlight fine hair strands and collar edges without washing out pupils/shadows
          if (m > 0.35 && detail > 0.015) {
            v = Math.max(v, detail * 1.9);
          }
          v *= m;
          // Softly melt lower chest/shoulders into pure void at bottom
          if (ny > 0.62) {
            const bFade = 1 - Math.min(1, (ny - 0.62) / 0.38);
            v *= Math.pow(bFade, 2.2);
          }
        }

        // Very gentle edge-only border fade so uploaded portraits melt into pure black
        const edgeDist = Math.max(Math.abs(nx), Math.abs(ny));
        if (edgeDist > 0.86) {
          const fade = 1 - Math.min(1, (edgeDist - 0.86) / 0.14);
          v *= fade * fade;
        }

        v = v < 0 ? 0 : v > 1 ? 1 : v;

        // Clip true blacks into pure void
        if (v < 0.042) continue;

        // Sobel gradient
        const tl = normLum[ym * cols + xm];
        const tc = normLum[ym * cols + x];
        const tr = normLum[ym * cols + xp];
        const ml = normLum[y * cols + xm];
        const mr = normLum[y * cols + xp];
        const bl = normLum[yp * cols + xm];
        const bc = normLum[yp * cols + x];
        const br = normLum[yp * cols + xp];

        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy);

        // Map luminance to calibrated ASCII glyph index
        let glyphIdx = Math.min(rampLen - 1, Math.max(0, Math.floor(Math.pow(v, 0.96) * (rampLen - 1))));

        // For crisp midtone/shadow contours (eyelids, hair strands, jawline), blend directional line symbols
        if (mag > edgeThreshold && v > 0.10 && v < 0.52) {
          const angle = Math.atan2(gy, gx); // -PI..PI
          const absAngle = Math.abs(angle);
          // Edge tangent is perpendicular to gradient
          if (absAngle < 0.38 || absAngle > Math.PI - 0.38) {
            glyphIdx = dirGlyphs.vert;
          } else if (Math.abs(absAngle - Math.PI * 0.5) < 0.38) {
            glyphIdx = dirGlyphs.horiz;
          } else if ((angle > 0.38 && angle < Math.PI * 0.5 - 0.38) || (angle < -Math.PI * 0.5 - 0.38 && angle > -Math.PI + 0.38)) {
            glyphIdx = dirGlyphs.diag1;
          } else {
            glyphIdx = dirGlyphs.diag2;
          }
        }

        const tx = originX + (x + 0.5) * cellW;
        const ty = originY + (y + 0.5) * cellH;

        // Accumulate focal centroid weighted toward upper-center face features
        if (ny > -0.65 && ny < 0.35 && Math.abs(nx) < 0.65) {
          const fw = v * v;
          focusWeightSum += fw;
          focusXSum += tx * fw;
          focusYSum += ty * fw;
        }

        activeCells.push({
          tx,
          ty,
          nx,
          ny,
          lum: v,
          edge: Math.min(1, mag),
          glyphIdx
        });
      }
    }

    const focusX = focusWeightSum > 0 ? focusXSum / focusWeightSum : viewportW * 0.5;
    const focusY = focusWeightSum > 0 ? focusYSum / focusWeightSum : viewportH * 0.44;

    return {
      cols,
      rows,
      cellW,
      cellH,
      totalW,
      totalH,
      originX,
      originY,
      focusX,
      focusY,
      cells: activeCells
    };
  }

  global.AsciiEngine = {
    FONT_FAMILY,
    calibrateGlyphRamp,
    buildGlyphAtlas,
    buildPortraitField
  };
})(window);

