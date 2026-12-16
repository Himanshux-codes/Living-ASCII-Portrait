/**
 * app.js
 * Living ASCII Portrait — Cinematic Reveal & Continuous Organic Simulation.
 */
(function () {
  'use strict';

  const {
    calibrateGlyphRamp,
    buildGlyphAtlas,
    buildPortraitField
  } = window.AsciiEngine;

  // DOM Elements
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('portrait-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const fileInput = document.getElementById('file-input');
  const btnReplay = document.getElementById('btn-replay');
  const btnZoom = document.getElementById('btn-zoom');
  const zoomStateLabel = document.getElementById('zoom-state');
  const btnReset = document.getElementById('btn-reset');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const dropOverlay = document.getElementById('drop-overlay');
  const statusWhisper = document.getElementById('status-whisper');

  // Default portrait relative path (works on both localhost and GitHub Pages)
  const DEFAULT_PORTRAIT_PATH = 'assets/himanshu.jpg';

  // Timing constants (seconds)
  const PHASE_CLUSTER_END = 1.25;   // Pure glowing particle core breathing & swirling
  const PHASE_REVEAL_END = 5.90;    // Full convergence into detailed portrait
  const ZOOM_SETTLE_TIME = 7.40;    // Smooth zoom-in completion time

  // Alpha batching configuration
  const ALPHA_BUCKETS = 16;

  // Application State
  let viewportW = window.innerWidth;
  let viewportH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let calibratedRamp = null;
  let atlasData = null;
  let glowSprite = null;
  let currentImage = null;
  let isCustomImage = false;
  let field = null;

  // Typed-array particle buffers (zero GC in animation loop)
  let count = 0;
  let pTargetX, pTargetY;
  let pNormX, pNormY;
  let pStartX, pStartY;
  let pCtrlX, pCtrlY;
  let pLum, pEdge;
  let pGlyph;
  let pDelay, pDuration;
  let pSeed, pOrbitSpeed, pOrbitRadius, pOrbitAngle;
  let pDistCenter;

  // Pre-allocated bucket lists for fast batched drawImage
  let bucketCounts = new Int32Array(ALPHA_BUCKETS);
  let bucketLists = Array.from({ length: ALPHA_BUCKETS }, () => new Int32Array(0));
  let bucketX = Array.from({ length: ALPHA_BUCKETS }, () => new Float32Array(0));
  let bucketY = Array.from({ length: ALPHA_BUCKETS }, () => new Float32Array(0));
  let bucketGlyph = Array.from({ length: ALPHA_BUCKETS }, () => new Uint16Array(0));

  // Animation & Camera State
  let animStartMs = performance.now();
  let lastFrameMs = animStartMs;
  let rafId = null;

  let zoomEnabled = true;
  let userZoomOffset = 0;
  let currentCamScale = 0.88;
  let currentCamX = viewportW * 0.5;
  let currentCamY = viewportH * 0.5;

  // Subtle pointer disturbance
  const pointer = {
    x: -9999,
    y: -9999,
    active: false,
    strength: 0
  };

  let idleTimer = null;
  let whisperTimer = null;

  // ---------------------------------------------------------------------------
  // Utilities & Easing
  // ---------------------------------------------------------------------------

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  // Fast deterministic pseudo-random in [0, 1)
  function hash01(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function showWhisper(text, persistent) {
    statusWhisper.textContent = text;
    statusWhisper.classList.add('is-visible');
    clearTimeout(whisperTimer);
    if (!persistent) {
      whisperTimer = setTimeout(() => {
        statusWhisper.classList.remove('is-visible');
      }, 2600);
    }
  }

  function bumpIdleTimer() {
    stage.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      stage.classList.add('is-idle');
    }, 3400);
  }

  // ---------------------------------------------------------------------------
  // Pre-rendered Glow Sprite (replaces expensive shadowBlur)
  // ---------------------------------------------------------------------------

  function createGlowSprite() {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.42)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.10)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  // ---------------------------------------------------------------------------
  // Canvas Sizing & Portrait Particle Initialization
  // ---------------------------------------------------------------------------

  function resizeCanvas() {
    viewportW = window.innerWidth;
    viewportH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(viewportW * dpr);
    canvas.height = Math.round(viewportH * dpr);
    canvas.style.width = viewportW + 'px';
    canvas.style.height = viewportH + 'px';
  }

  function ensureBucketCapacity(maxCount) {
    if (bucketLists[0].length >= maxCount) return;
    for (let b = 0; b < ALPHA_BUCKETS; b++) {
      bucketLists[b] = new Int32Array(maxCount);
      bucketX[b] = new Float32Array(maxCount);
      bucketY[b] = new Float32Array(maxCount);
      bucketGlyph[b] = new Uint16Array(maxCount);
    }
  }

  function rebuildPortrait(preserveTime) {
    if (!currentImage) return;

    if (!calibratedRamp) {
      calibratedRamp = calibrateGlyphRamp();
    }

    const tempAtlas = buildGlyphAtlas(calibratedRamp, 6, 10, dpr);
    field = buildPortraitField(currentImage, viewportW, viewportH, calibratedRamp, tempAtlas.glyphMap);
    atlasData = buildGlyphAtlas(calibratedRamp, field.cellW, field.cellH, dpr);

    const cells = field.cells;
    count = cells.length;
    ensureBucketCapacity(count);

    pTargetX = new Float32Array(count);
    pTargetY = new Float32Array(count);
    pNormX = new Float32Array(count);
    pNormY = new Float32Array(count);
    pStartX = new Float32Array(count);
    pStartY = new Float32Array(count);
    pCtrlX = new Float32Array(count);
    pCtrlY = new Float32Array(count);
    pLum = new Float32Array(count);
    pEdge = new Float32Array(count);
    pGlyph = new Uint16Array(count);
    pDelay = new Float32Array(count);
    pDuration = new Float32Array(count);
    pSeed = new Float32Array(count);
    pOrbitSpeed = new Float32Array(count);
    pOrbitRadius = new Float32Array(count);
    pOrbitAngle = new Float32Array(count);
    pDistCenter = new Float32Array(count);

    const cx = viewportW * 0.5;
    const cy = viewportH * 0.5;
    const clusterMaxR = Math.min(viewportW, viewportH) * 0.055;
    const maxDiag = Math.hypot(field.totalW * 0.5, field.totalH * 0.5) || 1;

    for (let i = 0; i < count; i++) {
      const c = cells[i];
      const r1 = hash01(i + 1.13);
      const r2 = hash01(i * 1.73 + 7.91);
      const r3 = hash01(i * 2.31 + 19.37);
      const r4 = hash01(i * 3.17 + 41.03);

      pTargetX[i] = c.tx;
      pTargetY[i] = c.ty;
      pNormX[i] = c.nx;
      pNormY[i] = c.ny;
      pLum[i] = c.lum;
      pEdge[i] = c.edge;
      pGlyph[i] = c.glyphIdx;
      pSeed[i] = r1 * Math.PI * 2;

      // Dense luminous cluster at screen center
      const angle = r2 * Math.PI * 2;
      const rad = Math.pow(r3, 1.45) * clusterMaxR;
      pOrbitAngle[i] = angle;
      pOrbitRadius[i] = rad;
      pOrbitSpeed[i] = (0.55 + r4 * 1.15) * (r1 > 0.5 ? 1 : -1);

      pStartX[i] = cx + Math.cos(angle) * rad;
      pStartY[i] = cy + Math.sin(angle) * rad;

      // Distance from facial focus determines organic radial wave timing
      const dx = c.tx - field.focusX;
      const dy = c.ty - field.focusY;
      const dist = Math.hypot(dx, dy);
      const normDist = Math.min(1, dist / maxDiag);
      pDistCenter[i] = normDist;

      // Swirl control point for curved organic expansion (rather than rigid straight lines)
      const targetAngle = Math.atan2(c.ty - cy, c.tx - cx);
      const swirlAngle = targetAngle + (r1 - 0.5) * 1.15 + (0.45 - normDist * 0.25);
      const burstR = Math.max(rad * 1.8, dist * (0.48 + r4 * 0.45));
      pCtrlX[i] = cx + Math.cos(swirlAngle) * burstR;
      pCtrlY[i] = cy + Math.sin(swirlAngle) * burstR;

      // Facial core & bright features converge slightly earlier; outer hair/shoulders follow fluidly
      const lumPriority = (1 - c.lum) * 0.35;
      pDelay[i] = normDist * 1.15 + lumPriority + r3 * 0.42;
      pDuration[i] = 2.45 + (1 - c.lum) * 0.45 + r2 * 0.75;
    }

    if (!preserveTime) {
      restartReveal();
    }
  }

  function restartReveal() {
    animStartMs = performance.now();
    currentCamScale = zoomEnabled ? 0.86 : 1.0;
    currentCamX = viewportW * 0.5;
    currentCamY = viewportH * 0.5;
  }

  // ---------------------------------------------------------------------------
  // Image Loading
  // ---------------------------------------------------------------------------

  function loadImageFromSource(src, label, custom) {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        const msg = custom ? 'Unable to decode uploaded image' : 'Unable to load default portrait';
        showWhisper(msg, !currentImage);
        return;
      }

      const prevImage = currentImage;
      const prevCustom = isCustomImage;
      currentImage = img;
      isCustomImage = !!custom;
      userZoomOffset = 0;

      try {
        rebuildPortrait(false);
        if (label) {
          showWhisper(label);
        } else {
          statusWhisper.classList.remove('is-visible');
        }
      } catch (err) {
        console.error('Failed to process portrait image:', err);
        currentImage = prevImage;
        isCustomImage = prevCustom;
        showWhisper('Unable to process portrait image', !currentImage);
      }
    };
    img.onerror = () => {
      console.error('Failed to load portrait image from source:', src);
      const msg = custom ? 'Unable to decode image' : 'Unable to load default portrait';
      showWhisper(msg, !currentImage);
    };
    img.src = src;
  }

  function handleUploadedFile(file) {
    const looksLikeImage = file && (
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name || '')
    );
    if (!looksLikeImage) {
      showWhisper('Select a portrait image file');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      loadImageFromSource(ev.target.result, file.name, true);
    };
    reader.onerror = () => {
      console.error('FileReader error reading uploaded image:', reader.error);
      showWhisper('Failed to read image file');
    };
    reader.readAsDataURL(file);
  }

  // ---------------------------------------------------------------------------
  // Animation & Render Loop
  // ---------------------------------------------------------------------------

  function renderFrame(nowMs) {
    rafId = requestAnimationFrame(renderFrame);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const elapsed = (nowMs - animStartMs) / 1000;

    // Pure black background
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, viewportW, viewportH);

    if (!field || !atlasData || count === 0) return;

    // Smooth pointer decay
    if (pointer.active) {
      pointer.strength += (1 - pointer.strength) * Math.min(1, dt * 8);
    } else {
      pointer.strength += (0 - pointer.strength) * Math.min(1, dt * 3);
    }

    // -------------------------------------------------------------------------
    // Camera Zoom & Focal Drift
    // -------------------------------------------------------------------------
    const cx = viewportW * 0.5;
    const cy = viewportH * 0.5;

    let desiredScale = 1.0 + userZoomOffset;
    let desiredFocusX = cx;
    let desiredFocusY = cy;

    if (zoomEnabled) {
      const zoomT = clamp01((elapsed - 0.8) / (ZOOM_SETTLE_TIME - 0.8));
      const easedZoom = easeInOutSine(zoomT);
      const breathe = elapsed > ZOOM_SETTLE_TIME
        ? Math.sin((elapsed - ZOOM_SETTLE_TIME) * 0.55) * 0.014
        : 0;

      // Smooth zoom from 0.86x wide view into 1.15x intimate portrait framing
      desiredScale = 0.86 + easedZoom * 0.29 + breathe + userZoomOffset;
      desiredFocusX = cx + (field.focusX - cx) * easedZoom;
      desiredFocusY = cy + (field.focusY - cy) * easedZoom;
    }

    desiredScale = Math.max(0.75, Math.min(1.9, desiredScale));
    const camLerp = Math.min(1, dt * 4.5);
    currentCamScale += (desiredScale - currentCamScale) * camLerp;
    currentCamX += (desiredFocusX - currentCamX) * camLerp;
    currentCamY += (desiredFocusY - currentCamY) * camLerp;

    // Apply camera transform centered on focal face point
    ctx.setTransform(
      dpr * currentCamScale, 0,
      0, dpr * currentCamScale,
      dpr * (cx - currentCamX * currentCamScale),
      dpr * (cy - currentCamY * currentCamScale)
    );

    // -------------------------------------------------------------------------
    // Phase 0 / 1 Luminous Core Halo (fades smoothly as face crystallizes)
    // -------------------------------------------------------------------------
    const clusterGlowFade = elapsed < PHASE_CLUSTER_END
      ? 0.65 + 0.35 * Math.sin(elapsed * 4.2)
      : Math.max(0, 1 - (elapsed - PHASE_CLUSTER_END) / 2.4);

    if (clusterGlowFade > 0.01 && glowSprite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const baseR = Math.min(viewportW, viewportH) * (0.14 + (1 - clusterGlowFade) * 0.12);
      const pulse = 1 + Math.sin(elapsed * 3.1) * 0.08;
      const r = baseR * pulse;
      ctx.globalAlpha = 0.42 * clusterGlowFade;
      ctx.drawImage(glowSprite, cx - r, cy - r, r * 2, r * 2);

      const coreR = r * 0.42;
      ctx.globalAlpha = 0.72 * clusterGlowFade;
      ctx.drawImage(glowSprite, cx - coreR, cy - coreR, coreR * 2, coreR * 2);
      ctx.restore();
    }

    // -------------------------------------------------------------------------
    // Update & Bucket Particles
    // -------------------------------------------------------------------------
    bucketCounts.fill(0);

    const { atlas, rects, bleed, drawW, drawH } = atlasData;
    const rampLen = rects.length;
    const halfW = drawW * 0.5;
    const halfH = drawH * 0.5;
    const cellH = field.cellH;

    // Traveling subtle light sweep across portrait every ~9s
    const sweepPos = ((elapsed * 0.22) % 2.4) - 0.7;

    // Pointer position in camera-space
    const invScale = 1 / currentCamScale;
    const ptrCamX = (pointer.x - cx) * invScale + currentCamX;
    const ptrCamY = (pointer.y - cy) * invScale + currentCamY;
    const ptrRadius = 95 * invScale;
    const ptrRadiusSq = ptrRadius * ptrRadius;

    // During cluster phase, render a rich subset of particles orbiting tightly
    const isPureCluster = elapsed < PHASE_CLUSTER_END;
    const stride = isPureCluster ? Math.max(1, Math.floor(count / 1600)) : 1;

    // Time quantized at ~12Hz for organic glyph flicker ticks
    const flickerTick = Math.floor(elapsed * 12);

    for (let i = 0; i < count; i += stride) {
      const lum = pLum[i];
      const seed = pSeed[i];
      const nx = pNormX[i];
      const ny = pNormY[i];

      let x, y;
      let alpha;
      let gIdx = pGlyph[i];

      // Subtle living micro-distortion wave (continuous organic motion)
      const waveAmp = 0.75 + pDistCenter[i] * 1.15;
      const waveX = Math.sin(ny * 4.4 + elapsed * 0.95 + seed * 0.25) *
                    Math.cos(nx * 3.6 - elapsed * 0.62) * waveAmp;
      const waveY = Math.cos(nx * 4.1 + elapsed * 0.78 - seed * 0.2) *
                    Math.sin(ny * 3.4 + elapsed * 0.88) * waveAmp;

      if (elapsed < PHASE_CLUSTER_END) {
        // Phase 0: Glowing central cluster breathing & swirling
        const appear = easeOutQuint(clamp01(elapsed / 0.75));
        const swirl = pOrbitAngle[i] + elapsed * pOrbitSpeed[i];
        const breathe = 0.82 + 0.22 * Math.sin(elapsed * 2.8 + seed);
        const r = pOrbitRadius[i] * appear * breathe;

        x = cx + Math.cos(swirl) * r + waveX * 0.6;
        y = cy + Math.sin(swirl) * r + waveY * 0.6;

        alpha = appear * (0.28 + lum * 0.68) * (0.78 + 0.22 * Math.sin(elapsed * 5.0 + seed));
        // Rapid sparkling ASCII symbols in the core cluster
        gIdx = Math.floor(hash01(i + flickerTick * 0.37) * Math.min(26, rampLen));
      } else {
        const localT = elapsed - PHASE_CLUSTER_END - pDelay[i];
        if (localT <= 0) {
          // Still waiting inside central cluster before launching
          const swirl = pOrbitAngle[i] + elapsed * pOrbitSpeed[i];
          const shrink = Math.max(0.25, 1 - (elapsed - PHASE_CLUSTER_END) * 0.45);
          const r = pOrbitRadius[i] * shrink;
          x = cx + Math.cos(swirl) * r;
          y = cy + Math.sin(swirl) * r;
          alpha = (0.22 + lum * 0.55) * shrink;
          gIdx = Math.floor(hash01(i + flickerTick * 0.41) * Math.min(24, rampLen));
        } else {
          const prog = clamp01(localT / pDuration[i]);
          if (prog < 1) {
            // Phase 1 & 2: Curved Bezier migration from cluster -> swirl waypoint -> face lattice
            const e = easeInOutCubic(prog);
            const inv = 1 - e;

            const launchTime = PHASE_CLUSTER_END + pDelay[i];
            const swirl = pOrbitAngle[i] + launchTime * pOrbitSpeed[i];
            const shrink = Math.max(0.25, 1 - pDelay[i] * 0.45);
            const sx = cx + Math.cos(swirl) * pOrbitRadius[i] * shrink;
            const sy = cy + Math.sin(swirl) * pOrbitRadius[i] * shrink;

            const tx = pTargetX[i] + waveX;
            const ty = pTargetY[i] + waveY;

            x = inv * inv * sx + 2 * inv * e * pCtrlX[i] + e * e * tx;
            y = inv * inv * sy + 2 * inv * e * pCtrlY[i] + e * e * ty;

            // Transient shimmer while flying; settles smoothly into true luminance
            const flightGlow = Math.sin(prog * Math.PI) * 0.35;
            alpha = lum * (0.35 + 0.65 * e) + flightGlow * (0.4 + 0.6 * lum);

            // Morph characters from sparkling punctuation into exact portrait glyph as prog -> 1
            if (prog < 0.86) {
              const lockChance = prog * prog;
              if (hash01(i * 0.71 + flickerTick) > lockChance) {
                const maxPool = Math.max(6, Math.floor(rampLen * (0.45 + 0.55 * prog)));
                gIdx = Math.floor(hash01(i * 1.19 + flickerTick * 0.63) * maxPool);
              }
            }
          } else {
            // Phase 3: Living Portrait State
            x = pTargetX[i] + waveX;
            y = pTargetY[i] + waveY;

            // Subtle pointer ripple disturbance
            if (pointer.strength > 0.01) {
              const pdx = x - ptrCamX;
              const pdy = y - ptrCamY;
              const dSq = pdx * pdx + pdy * pdy;
              if (dSq < ptrRadiusSq && dSq > 0.01) {
                const d = Math.sqrt(dSq);
                const push = (1 - d / ptrRadius);
                const force = push * push * 8.5 * pointer.strength;
                x += (pdx / d) * force;
                y += (pdy / d) * force;
              }
            }

            // Gentle living luminance flicker + periodic moonlight shimmer sweep
            const shimmer = 0.91 + 0.09 * Math.sin(elapsed * (1.8 + (seed % 1.4)) + seed * 3.1);
            const sweepDist = (nx * 0.65 + ny * 0.75) - sweepPos;
            const sweepBoost = Math.exp(-sweepDist * sweepDist * 9.5) * 0.11;

            alpha = lum * shimmer + sweepBoost * lum;

            // Subtle selective glyph mutation (~2.8% of midtone/edge cells transiently flicker)
            const flickRoll = hash01(i * 0.31 + flickerTick * 0.17);
            if (flickRoll > 0.972 && lum > 0.08 && lum < 0.82) {
              const delta = flickRoll > 0.986 ? 2 : -2;
              gIdx = Math.max(0, Math.min(rampLen - 1, gIdx + delta));
            }
          }
        }
      }

      if (alpha <= 0.025) continue;
      if (alpha > 1) alpha = 1;

      const b = Math.min(ALPHA_BUCKETS - 1, Math.max(0, Math.floor(alpha * ALPHA_BUCKETS)));
      const pos = bucketCounts[b]++;
      bucketX[b][pos] = x - halfW;
      bucketY[b][pos] = y - halfH;
      bucketGlyph[b][pos] = gIdx;
    }

    // Draw batched characters by alpha bucket
    ctx.globalCompositeOperation = 'source-over';
    for (let b = 0; b < ALPHA_BUCKETS; b++) {
      const len = bucketCounts[b];
      if (len === 0) continue;

      ctx.globalAlpha = (b + 1) / ALPHA_BUCKETS;
      const xs = bucketX[b];
      const ys = bucketY[b];
      const gs = bucketGlyph[b];

      for (let k = 0; k < len; k++) {
        const r = rects[gs[k]];
        ctx.drawImage(atlas, r.sx, r.sy, r.sw, r.sh, xs[k], ys[k], drawW, drawH);
      }
    }

    // Subtle additive glow on brightest highlight glyphs during reveal & settled state
    if (glowSprite && elapsed > PHASE_CLUSTER_END) {
      const topBucket = ALPHA_BUCKETS - 1;
      const topLen = bucketCounts[topBucket];
      if (topLen > 0) {
        const revealBoost = elapsed < PHASE_REVEAL_END
          ? 0.14
          : 0.06;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = revealBoost;
        const xs = bucketX[topBucket];
        const ys = bucketY[topBucket];
        const glowSize = cellH * 2.5;
        const glowStride = Math.max(1, Math.floor(topLen / 450));
        for (let k = 0; k < topLen; k += glowStride) {
          ctx.drawImage(
            glowSprite,
            xs[k] + halfW - glowSize * 0.5,
            ys[k] + halfH - glowSize * 0.5,
            glowSize,
            glowSize
          );
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Event Listeners & Controls
  // ---------------------------------------------------------------------------

  function toggleZoom() {
    zoomEnabled = !zoomEnabled;
    if (!zoomEnabled) {
      userZoomOffset = 0;
    }
    btnZoom.setAttribute('aria-pressed', String(zoomEnabled));
    zoomStateLabel.textContent = zoomEnabled ? 'On' : 'Off';
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function bindEvents() {
    let resizeTimeout = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {
        resizeCanvas();
        rebuildPortrait(true);
      }, 120);
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) {
        handleUploadedFile(file);
      }
      fileInput.value = '';
    });

    btnReplay.addEventListener('click', () => {
      restartReveal();
      showWhisper('Replaying');
    });

    btnZoom.addEventListener('click', () => {
      toggleZoom();
    });

    btnReset.addEventListener('click', () => {
      userZoomOffset = 0;
      zoomEnabled = true;
      btnZoom.setAttribute('aria-pressed', 'true');
      zoomStateLabel.textContent = 'On';

      if (isCustomImage || !currentImage) {
        loadImageFromSource(DEFAULT_PORTRAIT_PATH, 'Reset', false);
      } else {
        restartReveal();
        showWhisper('Reset');
      }
    });

    btnFullscreen.addEventListener('click', toggleFullscreen);

    document.addEventListener('fullscreenchange', () => {
      const isFs = !!document.fullscreenElement;
      btnFullscreen.setAttribute('aria-pressed', String(isFs));
    });

    // Drag & Drop anywhere on window
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      dropOverlay.classList.add('is-visible');
    });
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dropOverlay.classList.remove('is-visible');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.remove('is-visible');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        handleUploadedFile(file);
      }
    });

    // Subtle pointer tracking & idle fade
    window.addEventListener('mousemove', (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      bumpIdleTimer();
    });
    window.addEventListener('mouseleave', () => {
      pointer.active = false;
    });
    window.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      if (t) {
        pointer.x = t.clientX;
        pointer.y = t.clientY;
        pointer.active = true;
      }
      bumpIdleTimer();
    }, { passive: true });
    window.addEventListener('touchend', () => {
      pointer.active = false;
    });

    // Smooth wheel zoom fine-tuning
    window.addEventListener('wheel', (e) => {
      e.preventDefault();
      userZoomOffset = Math.max(-0.25, Math.min(0.65, userZoomOffset - e.deltaY * 0.0008));
      bumpIdleTimer();
    }, { passive: false });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (k === 'r') {
        restartReveal();
        showWhisper('Replaying');
      } else if (k === 'z') {
        toggleZoom();
      } else if (k === 'f') {
        toggleFullscreen();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  function init() {
    resizeCanvas();
    glowSprite = createGlowSprite();
    bindEvents();
    bumpIdleTimer();

    loadImageFromSource(DEFAULT_PORTRAIT_PATH, '', false);

    rafId = requestAnimationFrame(renderFrame);
  }

  init();
})();

