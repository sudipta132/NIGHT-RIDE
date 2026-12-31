export type WeatherCondition = 'clear' | 'haze' | 'cloudy' | 'light_rain' | 'heavy_rain';

export interface WeatherParams {
  condition: WeatherCondition;
  rainIntensity: number;    // 0 .. 1 (0 = no rain particles)
  cloudCover: number;       // 0 .. 1
  moonVisibility: number;   // 0 .. 1
  fogMultiplier: number;    // 0.9 .. 1.4
  roadWetnessTarget: number;// 0 .. 1 (smoothly dries after rain stops!)
  skyDarken: number;        // 0 .. 1
}

const WEATHER_PRESETS: Record<WeatherCondition, WeatherParams> = {
  clear: {
    condition: 'clear',
    rainIntensity: 0,
    cloudCover: 0.14,
    moonVisibility: 1.0,
    fogMultiplier: 0.92,
    roadWetnessTarget: 0.12,
    skyDarken: 0.0,
  },
  haze: {
    condition: 'haze',
    rainIntensity: 0,
    cloudCover: 0.28,
    moonVisibility: 0.78,
    fogMultiplier: 1.18,
    roadWetnessTarget: 0.18,
    skyDarken: 0.08,
  },
  cloudy: {
    condition: 'cloudy',
    rainIntensity: 0,
    cloudCover: 0.78,
    moonVisibility: 0.34,
    fogMultiplier: 1.08,
    roadWetnessTarget: 0.22,
    skyDarken: 0.22,
  },
  light_rain: {
    condition: 'light_rain',
    rainIntensity: 0.42,
    cloudCover: 0.88,
    moonVisibility: 0.18,
    fogMultiplier: 1.24,
    roadWetnessTarget: 0.78,
    skyDarken: 0.3,
  },
  heavy_rain: {
    condition: 'heavy_rain',
    rainIntensity: 1.0,
    cloudCover: 1.0,
    moonVisibility: 0.06,
    fogMultiplier: 1.38,
    roadWetnessTarget: 1.0,
    skyDarken: 0.42,
  },
};

export interface WeatherProbabilities {
  clear: number;
  haze: number;
  cloudy: number;
  light_rain: number;
  heavy_rain: number;
}

export const DEFAULT_WEATHER_PROBS: WeatherProbabilities = {
  clear: 0.45,
  haze: 0.25,
  cloudy: 0.2,
  light_rain: 0.07,
  heavy_rain: 0.03,
};

export function pickRandomWeather(probs: WeatherProbabilities = DEFAULT_WEATHER_PROBS): WeatherCondition {
  const total = probs.clear + probs.haze + probs.cloudy + probs.light_rain + probs.heavy_rain;
  let r = Math.random() * total;
  for (const key of ['clear', 'haze', 'cloudy', 'light_rain', 'heavy_rain'] as WeatherCondition[]) {
    r -= probs[key];
    if (r <= 0) return key;
  }
  return 'clear';
}

/**
 * Dynamic nighttime weather manager with smooth visual transitions
 * and gradual road drying after rain stops.
 * Synchronizable via multiplayer server `weather` string.
 */
export class WeatherSystem {
  public condition: WeatherCondition = 'clear';
  public rainIntensity = 0;
  public cloudCover = 0.14;
  public moonVisibility = 1.0;
  public fogMultiplier = 0.92;
  public roadWetness = 0.12;
  public skyDarken = 0.0;

  private target: WeatherParams = WEATHER_PRESETS.clear;
  private shiftTimer = 75;
  private lockedByMultiplayer = false;

  public setConditionImmediate(cond: WeatherCondition): void {
    const valid = WEATHER_PRESETS[cond] ? cond : 'clear';
    this.condition = valid;
    this.target = WEATHER_PRESETS[valid];
    this.rainIntensity = this.target.rainIntensity;
    this.cloudCover = this.target.cloudCover;
    this.moonVisibility = this.target.moonVisibility;
    this.fogMultiplier = this.target.fogMultiplier;
    this.roadWetness = this.target.roadWetnessTarget;
    this.skyDarken = this.target.skyDarken;
    this.shiftTimer = 140 + Math.random() * 80;
  }

  public transitionTo(cond: WeatherCondition): void {
    const valid = WEATHER_PRESETS[cond] ? cond : 'clear';
    this.condition = valid;
    this.target = WEATHER_PRESETS[valid];
    this.shiftTimer = 140 + Math.random() * 80;
  }

  public setMultiplayerControlled(controlled: boolean): void {
    this.lockedByMultiplayer = controlled;
  }

  public rollForNewRace(): WeatherCondition {
    const picked = pickRandomWeather();
    this.setConditionImmediate(picked);
    return picked;
  }

  public update(dt: number): void {
    if (!this.lockedByMultiplayer) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) {
        this.transitionTo(pickRandomWeather());
      }
    }

    // Smooth atmospheric transitions (~6-10s blend; road dries slowly ~28s!)
    const blendFast = 1 - Math.exp(-0.22 * dt);
    const wetRate = this.target.roadWetnessTarget > this.roadWetness ? 0.2 : 0.045;
    const blendWet = 1 - Math.exp(-wetRate * dt);

    this.rainIntensity += (this.target.rainIntensity - this.rainIntensity) * blendFast;
    this.cloudCover += (this.target.cloudCover - this.cloudCover) * blendFast;
    this.moonVisibility += (this.target.moonVisibility - this.moonVisibility) * blendFast;
    this.fogMultiplier += (this.target.fogMultiplier - this.fogMultiplier) * blendFast;
    this.skyDarken += (this.target.skyDarken - this.skyDarken) * blendFast;
    this.roadWetness += (this.target.roadWetnessTarget - this.roadWetness) * blendWet;
  }
}
