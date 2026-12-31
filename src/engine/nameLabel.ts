import * as THREE from 'three';

export interface NameLabelHandle {
  sprite: THREE.Sprite;
  setName: (name: string, accentHex: string) => void;
  updateDistance: (cameraPos: THREE.Vector3, worldPos: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * Clean camera-facing floating player nameplate (Minecraft-style)
 * positioned above a vehicle's roof with dark translucent pill backdrop,
 * paint-matched dot, distance scaling, smooth fade-out, and depth testing
 * so solid buildings naturally hide labels behind them.
 */
export function createNameLabel(name: string, accentHex: string): NameLabelHandle {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    opacity: 0.95,
  });

  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, 2.05, 0);
  sprite.scale.set(3.2, 0.7, 1);
  sprite.renderOrder = 10;

  let currentName = '';
  let currentHex = '';

  const draw = (nextName: string, nextHex: string) => {
    const clean = (nextName || 'RACER').toUpperCase().slice(0, 14);
    if (clean === currentName && nextHex === currentHex) return;
    currentName = clean;
    currentHex = nextHex;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = '700 42px "Chakra Petch", Inter, system-ui, sans-serif';
    const textW = ctx.measureText(clean).width;
    const pillW = Math.min(484, Math.max(180, textW + 96));
    const pillH = 74;
    const px = (canvas.width - pillW) * 0.5;
    const py = (canvas.height - pillH) * 0.5;
    const r = 14;

    // Rounded dark translucent backdrop
    ctx.beginPath();
    ctx.moveTo(px + r, py);
    ctx.lineTo(px + pillW - r, py);
    ctx.quadraticCurveTo(px + pillW, py, px + pillW, py + r);
    ctx.lineTo(px + pillW, py + pillH - r);
    ctx.quadraticCurveTo(px + pillW, py + pillH, px + pillW - r, py + pillH);
    ctx.lineTo(px + r, py + pillH);
    ctx.quadraticCurveTo(px, py + pillH, px, py + pillH - r);
    ctx.lineTo(px, py + r);
    ctx.quadraticCurveTo(px, py, px + r, py);
    ctx.closePath();

    ctx.fillStyle = 'rgba(6, 9, 16, 0.76)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Accent dot matching player's car paint
    const dotX = px + 34;
    const dotY = py + pillH * 0.5;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 10, 0, Math.PI * 2);
    ctx.fillStyle = nextHex || '#00e5ff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crisp white label text
    ctx.fillStyle = '#f4f8fd';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(clean, dotX + 24, dotY + 2);

    texture.needsUpdate = true;
  };

  draw(name, accentHex);

  const updateDistance = (cameraPos: THREE.Vector3, worldPos: THREE.Vector3) => {
    const dist = cameraPos.distanceTo(worldPos);
    if (dist > 110) {
      sprite.visible = false;
      return;
    }
    sprite.visible = true;
    const fade = dist < 72 ? 1.0 : Math.max(0, 1 - (dist - 72) / 38);
    mat.opacity = 0.94 * fade;
    // Slight distance scaling keeps text crisp without blowing up huge close-up
    const scale = Math.max(0.75, Math.min(1.55, 0.72 + dist * 0.012));
    sprite.scale.set(3.1 * scale, 0.68 * scale, 1);
  };

  return {
    sprite,
    setName: draw,
    updateDistance,
    dispose: () => {
      texture.dispose();
      mat.dispose();
    },
  };
}
