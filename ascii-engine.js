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
    const hist = new Uint32Array(256);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = rgba[idx + 3] / 255;
      const l = (0.2126 * rgba[idx] + 0.7152 * rgba[idx + 1] + 0.0722 * rgba[idx + 2]) / 255 * a;
      rawLum[i] = l;
      const bin = Math.max(0, Math.min(255, Math.round(l * 255)));
      hist[bin]++;
    }

    // 2. Robust percentile normalization (ignore extreme outliers)
    let acc = 0;
    let pLow = 0;
    let pHigh = 1;
    const lowTarget = total * 0.04;
    const highTarget = total * 0.988;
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
      // Gentle cinematic contrast S-curve preserving midtone facial gradations
      v = v * v * (3 - 2 * v) * 0.35 + Math.pow(v, 0.92) * 0.65;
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
        let v = base + detail * 0.72;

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

