import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export interface RoadTextureSet {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  clearcoatRoughness: THREE.CanvasTexture;
}

/**
 * Generates high-detail wet Japanese expressway asphalt with lane markings,
 * worn tire grooves, rain puddles (mirror-smooth clearcoat pools), cracks,
 * expansion joints, and a Sobel tangent-space normal map.
 */
export function createRoadTextures(): RoadTextureSet {
  const W = 1024;
  const H = 1024;

  const [cCol, ctx] = createCanvas(W, H);
  const [cRough, rCtx] = createCanvas(W, H);
  const [cHeight, hCtx] = createCanvas(W, H);
  const [cCoat, ccCtx] = createCanvas(W, H);

  // Base damp dark asphalt
  ctx.fillStyle = '#15181f';
  ctx.fillRect(0, 0, W, H);
  rCtx.fillStyle = '#707070';
  rCtx.fillRect(0, 0, W, H);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, W, H);
  ccCtx.fillStyle = '#8a8a8a'; // slightly diffused damp clearcoat outside puddles
  ccCtx.fillRect(0, 0, W, H);

  // Fine asphalt stone aggregate + micro height variation
  for (let i = 0; i < 36000; i++) {
    const x = Math.random() * W;
    const y = Math.random() * H;
    const s = 1 + Math.random() * 2.1;
    const v = 14 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, s, s);

    const h = 85 + Math.floor(Math.random() * 90);
    hCtx.fillStyle = `rgb(${h},${h},${h})`;
    hCtx.fillRect(x, y, s, s);
  }

  // Subtle transverse expansion joints
  ctx.fillStyle = 'rgba(6,8,12,0.5)';
  hCtx.fillStyle = '#383838';
  for (const jy of [256, 768]) {
    ctx.fillRect(0, jy, W, 3);
    hCtx.fillRect(0, jy, W, 4);
  }

  // Subtle longitudinal asphalt cracks
  ctx.strokeStyle = 'rgba(6,8,10,0.45)';
  ctx.lineWidth = 1.5;
  hCtx.strokeStyle = '#323232';
  hCtx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    let cx = Math.random() * W;
    let cy = Math.random() * H;
    ctx.beginPath();
    hCtx.beginPath();
    ctx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (Math.random() - 0.5) * 28;
      cy += 22 + Math.random() * 34;
      ctx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    ctx.stroke();
    hCtx.stroke();
  }

  // Worn glossy tire tracks along 4 lanes
  const laneCenters = [0.16, 0.39, 0.61, 0.84];
  for (const lc of laneCenters) {
    const cx = lc * W;
    for (const tireOff of [-36, 36]) {
      const grad = ctx.createLinearGradient(cx + tireOff - 22, 0, cx + tireOff + 22, 0);
      grad.addColorStop(0, 'rgba(6,8,12,0)');
      grad.addColorStop(0.5, 'rgba(6,8,12,0.42)');
      grad.addColorStop(1, 'rgba(6,8,12,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx + tireOff - 22, 0, 44, H);

      const rGrad = rCtx.createLinearGradient(cx + tireOff - 24, 0, cx + tireOff + 24, 0);
      rGrad.addColorStop(0, 'rgba(22,22,22,0)');
      rGrad.addColorStop(0.5, 'rgba(18,18,18,0.85)');
      rGrad.addColorStop(1, 'rgba(22,22,22,0)');
      rCtx.fillStyle = rGrad;
      rCtx.fillRect(cx + tireOff - 24, 0, 48, H);

      const ccGrad = ccCtx.createLinearGradient(cx + tireOff - 24, 0, cx + tireOff + 24, 0);
      ccGrad.addColorStop(0, 'rgba(40,40,40,0)');
      ccGrad.addColorStop(0.5, 'rgba(30,30,30,0.75)');
      ccGrad.addColorStop(1, 'rgba(40,40,40,0)');
      ccCtx.fillStyle = ccGrad;
      ccCtx.fillRect(cx + tireOff - 24, 0, 48, H);
    }
  }

  // Realistic rain puddles (flat normal, ultra-low roughness & mirror clearcoat!)
  for (let i = 0; i < 30; i++) {
    const px = Math.random() * W;
    const py = Math.random() * H;
    const rx = 32 + Math.random() * 80;
    const ry = 55 + Math.random() * 145;
    const rm = Math.max(rx, ry);

    const drawPool = (targetCtx: CanvasRenderingContext2D, inner: string, mid: string) => {
      const pGrad = targetCtx.createRadialGradient(px, py, 6, px, py, rm);
      pGrad.addColorStop(0, inner);
      pGrad.addColorStop(0.65, mid);
      pGrad.addColorStop(1, 'rgba(0,0,0,0)');
      targetCtx.save();
      targetCtx.translate(px, py);
      targetCtx.scale(rx / rm, ry / rm);
      targetCtx.translate(-px, -py);
      targetCtx.fillStyle = pGrad;
      targetCtx.fillRect(px - rm, py - rm, rm * 2, rm * 2);
      targetCtx.restore();
    };

    drawPool(rCtx, 'rgba(8,8,8,0.96)', 'rgba(20,20,20,0.75)');
    drawPool(ccCtx, 'rgba(5,5,5,0.96)', 'rgba(18,18,18,0.8)');
    drawPool(hCtx, 'rgba(128,128,128,0.96)', 'rgba(128,128,128,0.72)');

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#090d14';
    ctx.beginPath();
    ctx.ellipse(px, py, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Edge shoulder lines (realistic slightly worn paint)
  ctx.fillStyle = 'rgba(218,225,235,0.82)';
  ctx.fillRect(26, 0, 14, H);
  ctx.fillRect(W - 40, 0, 14, H);

  // Subtle amber shoulder cat-eye rumble markers
  ctx.fillStyle = 'rgba(245,162,40,0.38)';
  for (let y = 0; y < H; y += 64) {
    ctx.fillRect(8, y, 10, 28);
    ctx.fillRect(W - 18, y, 10, 28);
  }

  // Center double amber divider (Tokyo expressway style)
  ctx.fillStyle = 'rgba(235,168,42,0.85)';
  ctx.fillRect(W * 0.5 - 12, 0, 7, H);
  ctx.fillRect(W * 0.5 + 5, 0, 7, H);

  // Dashed lane separators
  ctx.fillStyle = 'rgba(212,220,232,0.76)';
  for (let y = 24; y < H; y += 160) {
    ctx.fillRect(W * 0.265 - 4, y, 8, 86);
    ctx.fillRect(W * 0.735 - 4, y, 8, 86);
  }

  // Subtle painted lane arrows & Japanese speed stencils
  ctx.fillStyle = 'rgba(205,215,228,0.42)';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('60', W * 0.16, 480);
  ctx.fillText('60', W * 0.84, 960);

  // Convert height canvas -> Sobel tangent-space Normal Map
  const [cNorm, nCtx] = createCanvas(W, H);
  const srcData = hCtx.getImageData(0, 0, W, H).data;
  const dstImg = nCtx.createImageData(W, H);
  const dst = dstImg.data;
  const strength = 2.1;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % W) + W) % W;
    const wy = ((y % H) + H) % H;
    return srcData[(wy * W + wx) * 4] / 255;
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hU = sampleH(x, y - 1);
      const hD = sampleH(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * W + x) * 4;
      dst[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0);

  return {
    albedo: finalizeTexture(cCol, 1, 1, true),
    roughness: finalizeTexture(cRough, 1, 1, false),
    normal: finalizeTexture(cNorm, 1, 1, false),
    clearcoatRoughness: finalizeTexture(cCoat, 1, 1, false),
  };
}

export function createTunnelWallTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#1b1f27';
  ctx.fillRect(0, 0, 512, 512);

  // Ceramic / concrete tile panels
  ctx.strokeStyle = 'rgba(8,10,14,0.7)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Lower safety stripe
  ctx.fillStyle = '#e59a1c';
  ctx.fillRect(0, 420, 512, 22);
  ctx.fillStyle = '#0d1016';
  for (let x = -32; x < 544; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 442);
    ctx.lineTo(x + 22, 442);
    ctx.lineTo(x + 40, 420);
    ctx.lineTo(x + 18, 420);
    ctx.closePath();
    ctx.fill();
  }

  // Grime gradient at bottom
  const g = ctx.createLinearGradient(0, 260, 0, 512);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 260, 512, 252);

  return finalizeTexture(canvas, 1, 1, true);
}

export interface ArchitecturalPBRSet {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
}

function buildNormalFromHeight(hCanvas: HTMLCanvasElement, strength = 2.0): THREE.CanvasTexture {
  const W = hCanvas.width;
  const H = hCanvas.height;
  const hCtx = hCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, W, H).data;
  const [nCanvas, nCtx] = createCanvas(W, H);
  const dstImg = nCtx.createImageData(W, H);
  const dst = dstImg.data;
  const s = (x: number, y: number) => src[((((y % H) + H) % H) * W + (((x % W) + W) % W)) * 4] / 255;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (s(x - 1, y) - s(x + 1, y)) * strength;
      const dy = (s(x, y - 1) - s(x, y + 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * W + x) * 4;
      dst[i] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0);
  return finalizeTexture(nCanvas, 1, 1, false);
}

/**
 * Draws realistic subtle weathered window with mullion frame, dark reflective glass,
 * occasional blinds/curtains, and sparse muted interior glow strictly inside the glass.
 */
function paintRealisticWindow(
  aCtx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  hCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  litProb: number,
  warmBias: number
): void {
  // Recessed outer dark aluminum frame
  hCtx.fillStyle = '#383838';
  hCtx.fillRect(x, y, w, h);
  rCtx.fillStyle = '#999999';
  rCtx.fillRect(x, y, w, h);
  aCtx.fillStyle = '#181a1f';
  aCtx.fillRect(x, y, w, h);

  // Inner glass inset
  const gx = x + 2;
  const gy = y + 2;
  const gw = Math.max(2, w - 4);
  const gh = Math.max(2, h - 4);

  // Glass is smooth (low roughness) & deeply recessed in height map
  rCtx.fillStyle = '#1c1c1c';
  rCtx.fillRect(gx, gy, gw, gh);
  hCtx.fillStyle = '#181818';
  hCtx.fillRect(gx, gy, gw, gh);

  const isLit = Math.random() < litProb;
  if (!isLit) {
    // Realistic dark slate glass with subtle top sky reflection gradient
    const g = aCtx.createLinearGradient(gx, gy, gx, gy + gh);
    g.addColorStop(0, '#141a24');
    g.addColorStop(1, '#090c12');
    aCtx.fillStyle = g;
    aCtx.fillRect(gx, gy, gw, gh);
    // Zero emissive on unlit glass!
  } else {
    const isWarm = Math.random() < warmBias;
    const baseHex = isWarm
      ? ['#c9a574', '#b89468', '#d4b384', '#a8875f'][Math.floor(Math.random() * 4)]
      : ['#8da6ba', '#7d95a8', '#a0b6c7'][Math.floor(Math.random() * 3)];
    const dim = 0.28 + Math.random() * 0.48;

    const grad = aCtx.createLinearGradient(gx, gy, gx, gy + gh);
    grad.addColorStop(0, baseHex);
    grad.addColorStop(1, '#26211e');
    aCtx.save();
    aCtx.globalAlpha = 0.72;
    aCtx.fillStyle = grad;
    aCtx.fillRect(gx, gy, gw, gh);
    aCtx.restore();

    eCtx.save();
    eCtx.globalAlpha = dim;
    eCtx.fillStyle = baseHex;
    eCtx.fillRect(gx, gy, gw, gh);

    // Subtle blinds or curtain silhouette cutting across lit pane
    if (Math.random() < 0.52) {
      eCtx.fillStyle = '#000000';
      eCtx.globalAlpha = 0.65;
      if (Math.random() < 0.5) {
        // Upper blinds drawn partway
        eCtx.fillRect(gx, gy, gw, gh * (0.28 + Math.random() * 0.35));
      } else {
        // Side curtain silhouette
        const cw = gw * (0.25 + Math.random() * 0.22);
        eCtx.fillRect(gx, gy, cw, gh);
        eCtx.fillRect(gx + gw - cw, gy, cw, gh);
      }
    }
    eCtx.restore();
  }

  // Center mullion divider bar
  if (gw > 10) {
    aCtx.fillStyle = '#14161b';
    aCtx.fillRect(Math.floor(gx + gw * 0.5), gy, 1, gh);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(Math.floor(gx + gw * 0.5), gy, 1, gh);
  }

  // Weathering rain-drip stain right beneath window sill
  aCtx.fillStyle = 'rgba(0,0,0,0.22)';
  aCtx.fillRect(x, y + h, w, 3);
}

/**
 * Generates 6 distinct realistic weathered urban PBR texture sets:
 * 0: Japanese Apartment Block (weathered concrete stucco)
 * 1: Glass Commercial Office Tower (curtain wall steel mullions)
 * 2: Tokyo Commercial Mid-rise (tiled concrete + ground shopfront)
 * 3: Weathered Industrial Brick Warehouse
 * 4: Corrugated Galvanized Metal Depot
 * 5: Raw Concrete Parking Deck
 */
export function createArchitecturalTextureSet(familyIndex: number): ArchitecturalPBRSet {
  const W = 512;
  const H = 512;
  const [cAlb, aCtx] = createCanvas(W, H);
  const [cRough, rCtx] = createCanvas(W, H);
  const [cHeight, hCtx] = createCanvas(W, H);
  const [cEmit, eCtx] = createCanvas(W, H);

  // Emissive starts strictly BLACK so structural walls NEVER glow!
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);
  hCtx.fillStyle = '#909090';
  hCtx.fillRect(0, 0, W, H);

  const family = familyIndex % 6;

  if (family === 0) {
    // Apartment block: weathered warm-grey Japanese concrete stucco
    aCtx.fillStyle = '#363638';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(0, 0, W, H);

    // Concrete grain & panel seams
    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const v = 42 + Math.floor(Math.random() * 24);
      aCtx.fillStyle = `rgb(${v},${v},${v + 2})`;
      aCtx.fillRect(x, y, 2, 2);
    }
    aCtx.strokeStyle = 'rgba(18,18,22,0.55)';
    hCtx.strokeStyle = '#606060';
    for (let y = 0; y < H; y += 64) {
      aCtx.beginPath(); aCtx.moveTo(0, y); aCtx.lineTo(W, y); aCtx.stroke();
      hCtx.beginPath(); hCtx.moveTo(0, y); hCtx.lineTo(W, y); hCtx.stroke();
    }
    // Recessed apartment sliding windows & balcony spandrel bands
    for (let r = 0; r < 8; r++) {
      const fy = r * 64;
      aCtx.fillStyle = '#29292c';
      aCtx.fillRect(0, fy + 44, W, 18); // balcony parapet band
      hCtx.fillStyle = '#b4b4b4';
      hCtx.fillRect(0, fy + 44, W, 18);
      for (let c = 0; c < 6; c++) {
        paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 85 + 14, fy + 14, 52, 28, 0.28, 0.85);
      }
    }
  } else if (family === 1) {
    // Glass Office Tower: dark slate curtain wall with gunmetal mullions
    aCtx.fillStyle = '#1b1f26';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#383838';
    rCtx.fillRect(0, 0, W, H);

    for (let r = 0; r < 10; r++) {
      const fy = r * 51;
      // Spandrel aluminum floor beam
      aCtx.fillStyle = '#252a33';
      aCtx.fillRect(0, fy, W, 16);
      rCtx.fillStyle = '#707070';
      rCtx.fillRect(0, fy, W, 16);
      hCtx.fillStyle = '#b8b8b8';
      hCtx.fillRect(0, fy, W, 16);
      const floorLit = Math.random() < 0.45 ? 0.34 : 0.08;
      for (let c = 0; c < 8; c++) {
        paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 64 + 6, fy + 18, 52, 30, floorLit, 0.32);
      }
    }
  } else if (family === 2) {
    // Tokyo Commercial Mid-rise: dark ceramic tile cladding + warm recessed ground shopfront
    aCtx.fillStyle = '#2d2b2b';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#a8a8a8';
    rCtx.fillRect(0, 0, W, H);

    // Subtle tile courses
    aCtx.strokeStyle = 'rgba(0,0,0,0.28)';
    for (let y = 0; y < H; y += 16) {
      aCtx.beginPath(); aCtx.moveTo(0, y); aCtx.lineTo(W, y); aCtx.stroke();
    }
    for (let r = 0; r < 7; r++) {
      const fy = r * 62;
      for (let c = 0; c < 5; c++) {
        paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 102 + 18, fy + 14, 62, 32, 0.24, 0.65);
      }
    }
    // Ground floor shopfront bay with rolled shutters + muted warm convenience window
    aCtx.fillStyle = '#1d1e22';
    aCtx.fillRect(0, 444, W, 68);
    aCtx.fillStyle = '#33363d';
    for (let x = 16; x < 240; x += 8) {
      aCtx.fillRect(x, 456, 5, 50); // rolled steel shutter
    }
    paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, 270, 456, 210, 48, 0.85, 0.88);
  } else if (family === 3) {
    // Industrial weathered brick & mortar warehouse
    aCtx.fillStyle = '#3a2926';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fillRect(0, 0, W, H);

    // Brick pattern + weathering
    for (let y = 0; y < H; y += 12) {
      const off = (y / 12) % 2 === 0 ? 0 : 12;
      for (let x = -12; x < W; x += 24) {
        const shade = (Math.random() - 0.5) * 16;
        aCtx.fillStyle = `rgb(${58 + shade},${40 + shade * 0.7},${36 + shade * 0.6})`;
        aCtx.fillRect(x + off, y, 22, 10);
        hCtx.fillStyle = '#a6a6a6';
        hCtx.fillRect(x + off, y, 22, 10);
      }
    }
    // High clerestory factory windows
    for (let c = 0; c < 6; c++) {
      paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 84 + 14, 90, 56, 36, 0.22, 0.75);
      paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 84 + 14, 240, 56, 36, 0.14, 0.75);
    }
    // Large industrial roll-up loading bay doors
    for (let b = 0; b < 2; b++) {
      const bx = 64 + b * 224;
      aCtx.fillStyle = '#24272d';
      aCtx.fillRect(bx, 368, 148, 144);
      hCtx.fillStyle = '#484848';
      hCtx.fillRect(bx, 368, 148, 144);
      for (let ry = 374; ry < 512; ry += 10) {
        aCtx.fillStyle = '#1b1e24';
        aCtx.fillRect(bx + 4, ry, 140, 4);
      }
    }
  } else if (family === 4) {
    // Corrugated galvanized metal industrial depot
    aCtx.fillStyle = '#2c3138';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#8e8e8e';
    rCtx.fillRect(0, 0, W, H);

    for (let x = 0; x < W; x += 12) {
      aCtx.fillStyle = x % 24 === 0 ? '#363c44' : '#252a30';
      aCtx.fillRect(x, 0, 6, H);
      hCtx.fillStyle = x % 24 === 0 ? '#b2b2b2' : '#707070';
      hCtx.fillRect(x, 0, 6, H);
    }
    // Subtle vertical grime streaks near roof/base
    const topGrime = aCtx.createLinearGradient(0, 0, 0, 120);
    topGrime.addColorStop(0, 'rgba(0,0,0,0.45)');
    topGrime.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = topGrime;
    aCtx.fillRect(0, 0, W, 120);
    // Horizontal structural beam bands
    for (const by of [128, 280, 412]) {
      aCtx.fillStyle = '#1c2026';
      aCtx.fillRect(0, by, W, 14);
      hCtx.fillStyle = '#c0c0c0';
      hCtx.fillRect(0, by, W, 14);
    }
    for (let c = 0; c < 4; c++) {
      paintRealisticWindow(aCtx, eCtx, rCtx, hCtx, c * 124 + 28, 168, 72, 24, 0.25, 0.6);
    }
  } else {
    // Poured concrete parking garage / civic structure
    aCtx.fillStyle = '#2e3136';
    aCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#d0d0d0';
    rCtx.fillRect(0, 0, W, H);

    for (let i = 0; i < 6000; i++) {
      const v = 38 + Math.floor(Math.random() * 20);
      aCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      aCtx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    for (let r = 0; r < 5; r++) {
      const fy = r * 102;
      // Dark open deck bay shadow
      aCtx.fillStyle = '#0d1015';
      aCtx.fillRect(0, fy + 18, W, 46);
      hCtx.fillStyle = '#202020';
      hCtx.fillRect(0, fy + 18, W, 46);
      // Faint fluorescent ceiling strips deep inside deck
      eCtx.fillStyle = '#6e7c85';
      eCtx.globalAlpha = 0.28;
      for (let lx = 36; lx < W; lx += 120) {
        eCtx.fillRect(lx, fy + 24, 48, 4);
      }
      eCtx.globalAlpha = 1;
      // Concrete parapet ledge + hazard band
      aCtx.fillStyle = '#383c42';
      aCtx.fillRect(0, fy + 64, W, 38);
      hCtx.fillStyle = '#c8c8c8';
      hCtx.fillRect(0, fy + 64, W, 38);
      aCtx.fillStyle = '#8f6c22';
      aCtx.fillRect(0, fy + 64, W, 4);
    }
  }

  // Universal bottom ambient-occlusion / street grime darkening gradient
  const botGrime = aCtx.createLinearGradient(0, H - 110, 0, H);
  botGrime.addColorStop(0, 'rgba(0,0,0,0)');
  botGrime.addColorStop(1, 'rgba(0,0,0,0.58)');
  aCtx.fillStyle = botGrime;
  aCtx.fillRect(0, H - 110, W, 110);

  return {
    albedo: finalizeTexture(cAlb, 1, 1, true),
    normal: buildNormalFromHeight(cHeight, 2.2),
    roughness: finalizeTexture(cRough, 1, 1, false),
    emissive: finalizeTexture(cEmit, 1, 1, true),
  };
}

export function createBuildingFacadeTexture(variant: number): THREE.CanvasTexture {
  return createArchitecturalTextureSet(variant).albedo;
}

const NEON_SIGNS = [
  { text: '新宿', sub: 'SHINJUKU', bg: '#0c1020', fg: '#00f0ff', accent: '#ff2f8b' },
  { text: '夜走', sub: 'NIGHT RIDE', bg: '#150b16', fg: '#ff3b8e', accent: '#00e5ff' },
  { text: '湾岸', sub: 'EXPRESSWAY', bg: '#161108', fg: '#ffaa24', accent: '#ff5224' },
  { text: '高速', sub: 'SECTOR 07', bg: '#08161a', fg: '#39ffb0', accent: '#00e5ff' },
  { text: '零式', sub: 'APEX TUNING', bg: '#120d1e', fg: '#b388ff', accent: '#ff4fa3' },
  { text: '黒龍', sub: 'KURO GARAGE', bg: '#190a0d', fg: '#ff4757', accent: '#ffbd38' },
  { text: '風神', sub: 'TURBO LAB', bg: '#0a1220', fg: '#42d4ff', accent: '#ffd24c' },
  { text: '首都高', sub: 'LOOP ROUTE', bg: '#0d1510', fg: '#7eff7e', accent: '#00e5ff' },
];

export function createNeonSignTexture(index: number, vertical: boolean): THREE.CanvasTexture {
  const spec = NEON_SIGNS[index % NEON_SIGNS.length];
  const [canvas, ctx] = vertical ? createCanvas(160, 512) : createCanvas(512, 160);

  ctx.fillStyle = spec.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Glowing border frame
  ctx.strokeStyle = spec.fg;
  ctx.lineWidth = 10;
  ctx.shadowColor = spec.fg;
  ctx.shadowBlur = 18;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  // Accent bar
  ctx.fillStyle = spec.accent;
  ctx.shadowColor = spec.accent;
  ctx.shadowBlur = 12;
  if (vertical) {
    ctx.fillRect(24, canvas.height - 46, canvas.width - 48, 10);
  } else {
    ctx.fillRect(26, canvas.height - 30, canvas.width - 52, 8);
  }

  // Main characters
  ctx.fillStyle = spec.fg;
  ctx.shadowColor = spec.fg;
  ctx.shadowBlur = 22;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    ctx.font = 'bold 88px sans-serif';
    const chars = Array.from(spec.text);
    const step = (canvas.height - 130) / Math.max(1, chars.length);
    chars.forEach((ch, i) => {
      ctx.fillText(ch, canvas.width / 2, 76 + step * i + step * 0.45);
    });
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#e8f4ff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(spec.sub, canvas.width / 2, canvas.height - 24);
  } else {
    ctx.font = 'bold 68px sans-serif';
    ctx.fillText(spec.text, 130, 74);
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(spec.sub, 232, 74);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createStartFinishTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      const dark = ((x / sq) + (y / sq)) % 2 === 0;
      ctx.fillStyle = dark ? '#0d1016' : '#f0f5fa';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createFinishBannerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 192);
  ctx.fillStyle = '#080b12';
  ctx.fillRect(0, 0, 1024, 192);

  // Side checkers
  const sq = 24;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 8; j++) {
      ctx.fillStyle = (i + j) % 2 === 0 ? '#ffffff' : '#0b0e14';
      ctx.fillRect(i * sq, j * sq, sq, sq);
      ctx.fillRect(1024 - (i + 1) * sq, j * sq, sq, sq);
    }
  }

  // Cyan top/bottom trim
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(144, 12, 736, 8);
  ctx.fillStyle = '#ff2f8b';
  ctx.fillRect(144, 172, 736, 8);

  // Text
  ctx.fillStyle = '#f2f7ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur = 18;
  ctx.font = 'italic bold 92px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NIGHT RIDE', 512, 92);

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#7be7ff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('START  /  FINISH   •   SHINJUKU LOOP', 512, 148);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createRadialGlowTexture(innerColor = 'rgba(255,255,255,1)'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createBarrierTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, 512, 128);

  // Horizontal concrete beam line
  ctx.fillStyle = '#1f242c';
  ctx.fillRect(0, 92, 512, 36);
  ctx.fillStyle = '#404856';
  ctx.fillRect(0, 0, 512, 14);

  // Subtle reflective chevrons
  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = x % 128 === 0 ? 'rgba(255,170,40,0.8)' : 'rgba(220,230,245,0.72)';
    ctx.fillRect(x + 12, 42, 30, 18);
  }

  return finalizeTexture(canvas, 1, 1, true);
}

export function createSkyDomeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#03050a');
  grad.addColorStop(0.32, '#070b18');
  grad.addColorStop(0.55, '#12152b');
  grad.addColorStop(0.72, '#1f1734');
  grad.addColorStop(0.84, '#241a33');
  grad.addColorStop(1.0, '#080910');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Distant light pollution horizon glow (tasteful Tokyo magenta/cyan haze)
  const cGlow = ctx.createRadialGradient(130, 195, 10, 130, 195, 160);
  cGlow.addColorStop(0, 'rgba(0,180,255,0.22)');
  cGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cGlow;
  ctx.fillRect(0, 0, 512, 256);

  const mGlow = ctx.createRadialGradient(380, 190, 10, 380, 190, 150);
  mGlow.addColorStop(0, 'rgba(255,48,140,0.18)');
  mGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mGlow;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle stars high in zenith
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 115;
    const alpha = Math.random() * 0.55 + 0.15;
    ctx.fillStyle = `rgba(220,235,255,${alpha})`;
    ctx.fillRect(x, y, 1.3, 1.3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
