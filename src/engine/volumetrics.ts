import * as THREE from 'three';

/**
 * Custom GLSL volumetric light cone / beam material.
 * Produces soft-edged Fresnel-faded light shafts with axial distance falloff
 * and subtle atmospheric rain scatter shimmer — never hard white geometry cones.
 */
export function createVolumetricBeamMaterial(
  colorHex: number,
  opacity = 0.16,
  power = 2.4
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uPower: { value: power },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uPower;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        // Soft radial edge fade (Fresnel silhouette attenuation)
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edge = pow(clamp(ndotv, 0.0, 1.0), uPower);

        // Axial fade from bright source (vUv.y = 1.0) down to zero at far tip (vUv.y = 0.0)
        float distFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.9, vUv.y);

        // Subtle atmospheric mist shimmer drifting through beam
        float mist = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 3.5 + vUv.x * 9.0);

        float alpha = edge * distFade * mist * uOpacity;
        gl_FragColor = vec4(uColor * (1.1 + edge * 0.4), alpha);
      }
    `,
  });
}

/**
 * Generates a realistic dark-city equirectangular HDR-like environment texture
 * baked via PMREMGenerator so metallic car paint, glass, chrome rims, and
 * wet asphalt puddles show crisp night-city reflections without external HDR files.
 */
export function createNightCityEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05070e);

  // Night sky dome gradient inside env scene (deep charcoal-midnight for restrained realistic reflections)
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 512;
  skyCanvas.height = 256;
  const ctx = skyCanvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#020307');
  grad.addColorStop(0.35, '#050812');
  grad.addColorStop(0.49, '#121626');
  grad.addColorStop(0.55, '#191422');
  grad.addColorStop(0.64, '#080a10');
  grad.addColorStop(1.0, '#020305');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle distant horizon glow
  ctx.fillStyle = 'rgba(85, 130, 185, 0.14)';
  ctx.fillRect(0, 118, 512, 12);
  ctx.fillStyle = 'rgba(180, 120, 62, 0.14)';
  ctx.fillRect(0, 128, 512, 8);

  // Restrained lit building window clusters for crisp car-paint specular highlights
  for (let i = 0; i < 42; i++) {
    const x = Math.random() * 512;
    const y = 92 + Math.random() * 44;
    const w = 3 + Math.random() * 10;
    const h = 2 + Math.random() * 7;
    const palette = ['#bcd0e8', '#d9ba8c', '#74b8d4', '#c97ca4'];
    ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    ctx.globalAlpha = 0.25 + Math.random() * 0.35;
    ctx.fillRect(x, y, w, h);
  }
  ctx.globalAlpha = 1;

  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
  );
  envScene.add(skyDome);

  // Restrained overhead highway light strips (sleek metallic highlights, zero blown-out white glare)
  const stripMatCool = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.85, 2.3) });
  const stripMatWarm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.35, 0.72) });
  const stripMatCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.25, 1.75) });
  const stripMatMag = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.3, 0.85) });

  const stripGeo = new THREE.BoxGeometry(1.4, 0.3, 18);
  for (let i = -3; i <= 3; i++) {
    const s1 = new THREE.Mesh(stripGeo, i % 2 === 0 ? stripMatCool : stripMatWarm);
    s1.position.set(i * 4.5, 11, -10);
    envScene.add(s1);

    const s2 = new THREE.Mesh(stripGeo, i % 2 === 0 ? stripMatWarm : stripMatCool);
    s2.position.set(i * 4.5, 11, 10);
    envScene.add(s2);
  }

  // Lateral neon storefront reflection panels
  const panelGeo = new THREE.PlaneGeometry(8, 3.5);
  const pLeft = new THREE.Mesh(panelGeo, stripMatCyan);
  pLeft.position.set(-16, 2.8, 0);
  pLeft.rotation.y = Math.PI / 2;
  envScene.add(pLeft);

  const pRight = new THREE.Mesh(panelGeo, stripMatMag);
  pRight.position.set(16, 2.8, 0);
  pRight.rotation.y = -Math.PI / 2;
  envScene.add(pRight);

  const pFront = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), stripMatCool);
  pFront.position.set(0, 6.5, -18);
  envScene.add(pFront);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  skyTex.dispose();
  skyDome.geometry.dispose();
  (skyDome.material as THREE.Material).dispose();
  stripGeo.dispose();
  panelGeo.dispose();
  return rt.texture;
}

/**
 * Seamless procedural GLSL night sky shader with:
 * - Deep navy nighttime gradient (never pure black!)
 * - Visible moon with subtle procedural maria/crater surface detail & soft halo
 * - Subtle twinkling stars (clear & hazy nights)
 * - Soft drifting FBM cloud formations lit by moonlight & horizon glow
 * - Dynamic uniforms driven live by WeatherSystem (`uCloudCover`, `uMoonVis`, `uSkyDarken`)
 */
export function createNightSkyShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCloudCover: { value: 0.25 },
      uMoonVis: { value: 1.0 },
      uSkyDarken: { value: 0.0 },
      uMoonDir: { value: new THREE.Vector3(-0.42, 0.34, -0.84).normalize() },
      uZenithColor: { value: new THREE.Color(0x050a18) },
      uMidSkyColor: { value: new THREE.Color(0x0c1730) },
      uHorizonColor: { value: new THREE.Color(0x142034) },
      uCityGlowWarm: { value: new THREE.Color(0x2f2018) },
      uCityGlowCool: { value: new THREE.Color(0x15273e) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uCloudCover;
      uniform float uMoonVis;
      uniform float uSkyDarken;
      uniform vec3 uMoonDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uCityGlowWarm;
      uniform vec3 uCityGlowCool;

      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);

        // Rich deep navy nighttime gradient blending into horizon fog
        float tMid = smoothstep(0.0, 0.36, max(h, 0.0));
        float tTop = smoothstep(0.24, 0.9, max(h, 0.0));
        vec3 col = mix(uHorizonColor, uMidSkyColor, tMid);
        col = mix(col, uZenithColor, tTop);
        col *= (1.0 - uSkyDarken * 0.45);

        // Distant city horizon light glow
        float azim = atan(dir.z, dir.x);
        float glowBand = exp(-abs(h - 0.015) * 9.0);
        float warmSide = 0.5 + 0.5 * sin(azim + 1.1);
        float coolSide = 0.5 + 0.5 * sin(azim - 1.9);
        col += uCityGlowWarm * glowBand * warmSide * 0.72;
        col += uCityGlowCool * glowBand * coolSide * 0.62;

        if (h < 0.0) {
          col = mix(uHorizonColor, uZenithColor, smoothstep(0.0, -0.2, h));
        }

        // Compute moon disc, subtle procedural crater detail & atmospheric halo
        float moonDot = dot(dir, normalize(uMoonDir));
        float moonDisc = smoothstep(0.9985, 0.9990, moonDot);
        float moonGlow = pow(max(0.0, moonDot), 48.0) * 0.42 + pow(max(0.0, moonDot), 10.0) * 0.14;
        col += vec3(0.55, 0.68, 0.92) * moonGlow * uMoonVis * (1.0 - uCloudCover * 0.45);

        if (moonDisc > 0.01) {
          vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
          vec3 mUp = cross(uMoonDir, mRight);
          vec2 mUv = vec2(dot(dir, mRight), dot(dir, mUp)) * 32.0;
          float maria = fbm(mUv * 0.9 + 2.4);
          vec3 moonCol = mix(vec3(0.58, 0.62, 0.72), vec3(0.95, 0.96, 1.0), smoothstep(0.28, 0.72, maria));
          col = mix(col, moonCol, moonDisc * uMoonVis);
        }

        // Subtle stars on clear/haze nights above horizon
        float cloudMask = smoothstep(0.03, 0.24, h) * smoothstep(0.96, 0.42, h);
        float cloudDensity = 0.0;
        if (cloudMask > 0.01) {
          vec2 cloudUv = dir.xz / (max(h, 0.08) + 0.24);
          float c = fbm(cloudUv * 1.45 + vec2(uTime * 0.008, uTime * 0.004));
          // Dynamic cloud threshold driven by WeatherSystem!
          float lowThresh = mix(0.68, 0.30, uCloudCover);
          float highThresh = mix(0.90, 0.68, uCloudCover);
          cloudDensity = smoothstep(lowThresh, highThresh, c) * cloudMask * (0.28 + uCloudCover * 0.62);

          // Soft stars peeking between clouds
          float starZone = smoothstep(0.18, 0.56, h) * (1.0 - cloudDensity * 0.95) * (1.0 - uCloudCover * 0.65);
          if (starZone > 0.01) {
            vec2 sUv = dir.xz / max(h, 0.22) * 105.0;
            float sHash = hash(floor(sUv));
            if (sHash > 0.9945) {
              vec2 sLocal = fract(sUv) - 0.5;
              float dist = length(sLocal);
              float twinkle = 0.7 + 0.3 * sin(uTime * 1.8 + sHash * 120.0);
              col += vec3(0.84, 0.9, 1.0) * smoothstep(0.2, 0.02, dist) * twinkle * starZone * 0.72;
            }
          }

          // Moonlight-rimmed dark atmospheric clouds
          float moonLight = pow(max(0.0, moonDot), 6.0) * uMoonVis;
          vec3 cloudCol = mix(
            vec3(0.09, 0.13, 0.22),
            vec3(0.22, 0.28, 0.42),
            moonLight * 0.8 + (1.0 - tMid) * 0.32
          );
          col = mix(col, cloudCol, cloudDensity);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
