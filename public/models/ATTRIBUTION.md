# 3D Model Attribution

## `hero_coupe.glb`
- **Source:** Three.js Official Repository (`examples/models/gltf/ferrari.glb`, release `r172`)
- **Original Author:** `vicent091036` (originally published on Sketchfab)
- **License:** Creative Commons Attribution 4.0 International (**CC BY 4.0**)
  - https://creativecommons.org/licenses/by/4.0/
- **Modifications Made in NIGHT RIDE:**
  - Manufacturer badge/emblem trim nodes (`yellow_trim` / `Ferrari_Yellow` material) are neutralized/hidden at runtime so no copyrighted manufacturer logos are displayed in-game.
  - Physically based automotive materials upgraded at runtime (`MeshPhysicalMaterial` metallic clearcoat paint, emissive projector headlights, dynamic braking taillights, thermal brake disc glow, steering wheel animation, wheel spin, custom spoilers & aero parts).
  - Used as the shared high-detail base chassis for `KAZE RS-7`, `KURO GT-X`, and `SHINIGAMI V8` with per-car aero, stance, rim, paint, and performance configurations. You can drop additional custom `.glb` files into `public/models/` and map them in `src/gameplay/cars.ts`.

## `public/draco/`
- **Source:** Three.js Official Repository (`examples/jsm/libs/draco/gltf/`, release `r172`)
- **License:** Apache License 2.0 (Google Draco 3D compression library)
