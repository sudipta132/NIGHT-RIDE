import type { CarConfig, CarCustomization, CarId } from '../types';

export const PAINT_SWATCHES = [
  { name: 'Midnight Silver', hex: '#c8d2de' },
  { name: 'Wangan Blue', hex: '#1e6bff' },
  { name: 'Crimson Drift', hex: '#d92638' },
  { name: 'Obsidian Black', hex: '#151821' },
  { name: 'Cyber Cyan', hex: '#00c9e0' },
  { name: 'Amber Gold', hex: '#e59a1c' },
  { name: 'Jade Viper', hex: '#14b881' },
  { name: 'Pearl White', hex: '#e8edf2' },
  { name: 'Sakura Rose', hex: '#e04f8a' },
  { name: 'Graphite Matte', hex: '#434955' },
] as const;

export const UNDERGLOW_SWATCHES = [
  { name: 'Electric Cyan', hex: '#00e5ff' },
  { name: 'Neon Amber', hex: '#ff9d1a' },
  { name: 'Plasma Magenta', hex: '#ff2f8b' },
  { name: 'Acid Mint', hex: '#28ff9d' },
  { name: 'Ultraviolet', hex: '#7c4dff' },
  { name: 'Ice White', hex: '#d8f1ff' },
] as const;

export const CALIPER_SWATCHES = [
  { name: 'Brembo Red', hex: '#e52525' },
  { name: 'Gold', hex: '#f5b700' },
  { name: 'Cyan', hex: '#00d9ff' },
  { name: 'Acid Lime', hex: '#94ff00' },
] as const;

export const CARS: Record<CarId, CarConfig> = {
  kaze: {
    id: 'kaze',
    name: 'KAZE RS-7',
    codename: 'TYPE-R ROTARY',
    classLabel: 'DRIFT SPEC',
    description:
      'Featherweight twin-rotor widebody coupe tuned for razor-sharp corner entries and sweeping midnight drifts.',
    drivetrain: 'RWD',
    modelUrl: 'models/hero_coupe.glb',
    rimFinishHex: '#cfd6e0',
    stats: {
      speed: 78,
      acceleration: 84,
      handling: 94,
      drift: 96,
    },
    defaultCustomization: {
      paintHex: '#e8edf2',
      paintFinish: 'metallic',
      underglowHex: '#00e5ff',
      underglowEnabled: false,
      caliperHex: '#e52525',
      spoiler: 'gt_wing',
      rimStyle: 'split5',
    },
    physics: {
      maxSpeedKmh: 268,
      engineForce: 34,
      brakeForce: 46,
      reverseSpeedKmh: 62,
      steeringRate: 3.1,
      maxSteerAngle: 0.68,
      lateralGrip: 7.4,
      driftGrip: 2.3,
      dragCoeff: 0.00145,
      mass: 1180,
      overdriveBonus: 1.06,
      gearRatios: [0, 56, 98, 142, 188, 232, 275],
    },
    visual: {
      bodyLength: 4.35,
      bodyWidth: 1.92,
      bodyHeight: 1.18,
      wheelbase: 2.55,
      trackWidth: 1.66,
      wheelRadius: 0.34,
      wheelWidth: 0.27,
      cabinHeight: 0.44,
      cabinLength: 1.72,
      cabinOffsetZ: 0.22,
      hoodSlope: 0.14,
      headlightStyle: 'sharp',
      taillightStyle: 'bar',
    },
  },

  kuro: {
    id: 'kuro',
    name: 'KURO GT-X',
    codename: 'TWIN-TURBO INLINE',
    classLabel: 'STREET WEAPON',
    description:
      'All-weather twin-turbo coupe built for expressway pulls. Brutal mid-range grip with ferocious overdrive stability.',
    drivetrain: 'AWD',
    modelUrl: 'models/hero_coupe.glb',
    rimFinishHex: '#7d8592',
    stats: {
      speed: 89,
      acceleration: 91,
      handling: 86,
      drift: 78,
    },
    defaultCustomization: {
      paintHex: '#1e6bff',
      paintFinish: 'metallic',
      underglowHex: '#ff9d1a',
      underglowEnabled: false,
      caliperHex: '#f5b700',
      spoiler: 'gt_wing',
      rimStyle: 'mesh',
    },
    physics: {
      maxSpeedKmh: 288,
      engineForce: 39,
      brakeForce: 50,
      reverseSpeedKmh: 66,
      steeringRate: 2.85,
      maxSteerAngle: 0.62,
      lateralGrip: 8.6,
      driftGrip: 2.85,
      dragCoeff: 0.00138,
      mass: 1420,
      overdriveBonus: 1.0,
      gearRatios: [0, 62, 108, 154, 202, 248, 294],
    },
    visual: {
      bodyLength: 4.62,
      bodyWidth: 1.98,
      bodyHeight: 1.24,
      wheelbase: 2.72,
      trackWidth: 1.72,
      wheelRadius: 0.36,
      wheelWidth: 0.29,
      cabinHeight: 0.48,
      cabinLength: 1.9,
      cabinOffsetZ: 0.18,
      hoodSlope: 0.1,
      headlightStyle: 'dual',
      taillightStyle: 'quad',
    },
  },

  shinigami: {
    id: 'shinigami',
    name: 'SHINIGAMI V8',
    codename: 'MIDNIGHT INTERCEPTOR',
    classLabel: 'TOP SPEED',
    description:
      'Low-slung supercharged interceptor built for raw highway dominance. Heavy off the line, unstoppable past 200.',
    drivetrain: 'RWD',
    modelUrl: 'models/hero_coupe.glb',
    rimFinishHex: '#c8a65a',
    stats: {
      speed: 97,
      acceleration: 82,
      handling: 76,
      drift: 88,
    },
    defaultCustomization: {
      paintHex: '#151821',
      paintFinish: 'matte',
      underglowHex: '#ff2f8b',
      underglowEnabled: false,
      caliperHex: '#00d9ff',
      spoiler: 'lip',
      rimStyle: 'turbofan',
    },
    physics: {
      maxSpeedKmh: 308,
      engineForce: 41,
      brakeForce: 44,
      reverseSpeedKmh: 68,
      steeringRate: 2.65,
      maxSteerAngle: 0.6,
      lateralGrip: 7.0,
      driftGrip: 2.15,
      dragCoeff: 0.00125,
      mass: 1510,
      overdriveBonus: 1.12,
      gearRatios: [0, 66, 118, 168, 220, 268, 315],
    },
    visual: {
      bodyLength: 4.74,
      bodyWidth: 2.04,
      bodyHeight: 1.14,
      wheelbase: 2.78,
      trackWidth: 1.78,
      wheelRadius: 0.37,
      wheelWidth: 0.31,
      cabinHeight: 0.41,
      cabinLength: 1.76,
      cabinOffsetZ: 0.25,
      hoodSlope: 0.16,
      headlightStyle: 'wide',
      taillightStyle: 'split',
    },
  },
};

export const CAR_LIST: CarConfig[] = [CARS.kaze, CARS.kuro, CARS.shinigami];

const CUSTOMIZATION_KEY = 'nightshift_garage_v1';

export type GarageCustomizations = Record<CarId, CarCustomization>;

export function loadGarageCustomizations(): GarageCustomizations {
  const defaults: GarageCustomizations = {
    kaze: { ...CARS.kaze.defaultCustomization },
    kuro: { ...CARS.kuro.defaultCustomization },
    shinigami: { ...CARS.shinigami.defaultCustomization },
  };
  try {
    const raw = localStorage.getItem(CUSTOMIZATION_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GarageCustomizations>;
    for (const id of ['kaze', 'kuro', 'shinigami'] as CarId[]) {
      if (parsed[id]) {
        defaults[id] = { ...defaults[id], ...parsed[id] };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return defaults;
}

export function saveGarageCustomizations(data: GarageCustomizations): void {
  try {
    localStorage.setItem(CUSTOMIZATION_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

export function loadSelectedCarId(): CarId {
  try {
    const saved = localStorage.getItem('nightshift_selected_car');
    if (saved === 'kaze' || saved === 'kuro' || saved === 'shinigami') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'kuro';
}

export function saveSelectedCarId(id: CarId): void {
  try {
    localStorage.setItem('nightshift_selected_car', id);
  } catch {
    // Ignore storage errors
  }
}
