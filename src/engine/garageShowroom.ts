import * as THREE from 'three';

export interface GarageShowroomHandle {
  group: THREE.Group;
  carOrigin: THREE.Vector3;
  setVisible: (v: boolean) => void;
  dispose: () => void;
}

/**
 * Lightweight dark studio garage showroom placed far off-circuit so it has
 * zero FPS cost during races while letting metallic, glossy, and matte paint
 * finishes pop under calibrated spotlights and subtle floor reflection.
 */
export function buildGarageShowroom(): GarageShowroomHandle {
  const group = new THREE.Group();
  const origin = new THREE.Vector3(0, 120, 0);
  group.position.copy(origin);
  group.visible = false;

  const disposables: Array<{ dispose: () => void }> = [];

  // Dark studio polished concrete floor
  const floorGeo = new THREE.CircleGeometry(18, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1016,
    metalness: 0.42,
    roughness: 0.24,
    clearcoat: 0.55,
    clearcoatRoughness: 0.26,
    envMapIntensity: 0.85,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  group.add(floor);
  disposables.push(floorGeo, floorMat);

  // Subtle recessed turntable ring framing the vehicle
  const ringGeo = new THREE.RingGeometry(3.25, 3.38, 64);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x00e5ff,
    transparent: true,
    opacity: 0.5,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.015;
  group.add(ring);
  disposables.push(ringGeo, ringMat);

  // Enclosed dark cyclorama backdrop cylinder
  const wallGeo = new THREE.CylinderGeometry(18, 18, 11, 36, 1, true);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x090c12,
    roughness: 0.9,
    metalness: 0.1,
    side: THREE.BackSide,
  });
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.position.y = 5.5;
  group.add(walls);
  disposables.push(wallGeo, wallMat);

  // Overhead studio softbox strip ring (emissive accent reflected in clearcoat paint!)
  const topRingGeo = new THREE.TorusGeometry(4.4, 0.08, 8, 48);
  topRingGeo.rotateX(Math.PI / 2);
  const topRingMat = new THREE.MeshBasicMaterial({ color: 0xeaf4ff });
  const topRing = new THREE.Mesh(topRingGeo, topRingMat);
  topRing.position.y = 5.2;
  group.add(topRing);
  disposables.push(topRingGeo, topRingMat);

  // Studio 3-point lighting rig (only active when showroom is visible!)
  const keySpot = new THREE.SpotLight(0xfff4e6, 95, 22, Math.PI / 4, 0.65, 1.5);
  keySpot.position.set(5.2, 6.2, 4.8);
  keySpot.target.position.set(0, 0.6, 0);
  group.add(keySpot, keySpot.target);

  const rimSpot = new THREE.SpotLight(0x6bdcff, 85, 22, Math.PI / 4, 0.7, 1.5);
  rimSpot.position.set(-5.8, 4.8, -5.0);
  rimSpot.target.position.set(0, 0.7, 0);
  group.add(rimSpot, rimSpot.target);

  const overheadFill = new THREE.PointLight(0xffffff, 28, 14, 1.8);
  overheadFill.position.set(0, 4.8, 0.5);
  group.add(overheadFill);

  return {
    group,
    carOrigin: origin,
    setVisible: (v: boolean) => {
      group.visible = v;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
