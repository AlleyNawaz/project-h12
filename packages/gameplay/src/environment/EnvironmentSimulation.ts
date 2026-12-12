import { z } from "zod";

export const WeatherPresetSchema = z.enum([
  "clear_day",
  "golden_hour",
  "winter_haze",
  "monsoon_rain",
  "night_clear",
]);
export type WeatherPreset = z.infer<typeof WeatherPresetSchema>;

export interface AtmosphereState {
  /** Simulated time of day in hours [0, 24) */
  timeOfDayHours: number;
  /** Time progression speed (game minutes per real second; 0 = frozen) */
  timeScale: number;
  weather: WeatherPreset;
  /** Sun elevation angle in radians (-PI/2 to +PI/2) */
  sunElevationRad: number;
  /** Sun azimuth angle in radians */
  sunAzimuthRad: number;
  /** Normalized daylight intensity [0, 1] */
  daylightFactor: number;
  /** Road/surface wetness [0, 1] — drives specular sheen during monsoon */
  wetness: number;
  /** Rain precipitation intensity [0, 1] */
  rainIntensity: number;
  /** Fog density */
  fogDensity: number;
  /** RGB hex strings for sky zenith, horizon, sun, fog */
  skyZenithHex: string;
  skyHorizonHex: string;
  fogColorHex: string;
  sunColorHex: string;
  ambientColorHex: string;
  /** Whether campus street lamps & vehicle headlights should illuminate */
  streetLightsOn: boolean;
}

export class EnvironmentSimulation {
  private timeOfDayHours: number;
  private timeScale: number;
  private weather: WeatherPreset;
  private wetness = 0;

  constructor(initialHours = 16.4, initialWeather: WeatherPreset = "golden_hour", timeScale = 0.08) {
    this.timeOfDayHours = ((initialHours % 24) + 24) % 24;
    this.weather = initialWeather;
    this.timeScale = timeScale;
    this.wetness = initialWeather === "monsoon_rain" ? 0.85 : 0;
  }

  public setTimeOfDay(hours: number): void {
    this.timeOfDayHours = ((hours % 24) + 24) % 24;
  }

  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0, Math.min(20, scale));
  }

  public setWeather(weather: WeatherPreset): void {
    this.weather = weather;
    if (weather === "golden_hour") {
      this.timeOfDayHours = 17.1;
    } else if (weather === "night_clear") {
      this.timeOfDayHours = 21.2;
    } else if (weather === "clear_day") {
      this.timeOfDayHours = 11.0;
    } else if (weather === "winter_haze") {
      this.timeOfDayHours = 8.4;
    }
  }

  public getTimeOfDay(): number {
    return this.timeOfDayHours;
  }

  public getWeather(): WeatherPreset {
    return this.weather;
  }

  public step(dt: number): AtmosphereState {
    if (this.timeScale > 0) {
      this.timeOfDayHours = (this.timeOfDayHours + (dt * this.timeScale) / 60) % 24;
    }

    const targetWetness = this.weather === "monsoon_rain" ? 0.92 : 0.0;
    const rate = targetWetness > this.wetness ? 0.25 : 0.08;
    this.wetness += (targetWetness - this.wetness) * Math.min(1, dt * rate);

    return this.getState();
  }

  public getState(): AtmosphereState {
    // Islamabad solar arc (approx 33.6 N latitude): sunrise ~6:00, noon 12:30, sunset ~18:30
    const solarPhase = ((this.timeOfDayHours - 6.0) / 12.5) * Math.PI;
    const sunElevationRad = Math.sin(solarPhase) * 1.08;
    const sunAzimuthRad = -Math.PI * 0.45 + (this.timeOfDayHours / 24) * Math.PI * 1.9;
    const daylightFactor = Math.max(0, Math.min(1, (Math.sin(solarPhase) + 0.12) / 1.12));
    const isGolden =
      (this.timeOfDayHours >= 16.0 && this.timeOfDayHours <= 19.0) ||
      (this.timeOfDayHours >= 5.5 && this.timeOfDayHours <= 7.8);
    const isNight = daylightFactor < 0.18;

    let skyZenithHex = "#346494";
    let skyHorizonHex = "#c7d4df";
    let fogColorHex = "#c8d0d6";
    let sunColorHex = "#fff4dc";
    let ambientColorHex = "#8ba0b4";
    let fogDensity = 0.00095;
    let rainIntensity = 0;

    if (isNight) {
      skyZenithHex = "#0c1320";
      skyHorizonHex = "#1b2638";
      fogColorHex = "#182130";
      sunColorHex = "#7892b8";
      ambientColorHex = "#2a384e";
      fogDensity = 0.0014;
    } else if (isGolden || this.weather === "golden_hour") {
      skyZenithHex = "#365678";
      skyHorizonHex = "#e5a66c";
      fogColorHex = "#d8ab82";
      sunColorHex = "#ffbe73";
      ambientColorHex = "#a8917d";
      fogDensity = 0.00125;
    }

    if (this.weather === "winter_haze") {
      skyZenithHex = isNight ? "#161d26" : "#7e8e98";
      skyHorizonHex = isNight ? "#27313d" : "#cdc6b8";
      fogColorHex = isNight ? "#232c36" : "#cbc5b9";
      fogDensity = 0.0028;
    } else if (this.weather === "monsoon_rain") {
      skyZenithHex = isNight ? "#0d131a" : "#44525e";
      skyHorizonHex = isNight ? "#1c242d" : "#7d8b96";
      fogColorHex = isNight ? "#19222a" : "#798791";
      sunColorHex = "#cfd9e2";
      ambientColorHex = "#5e6c78";
      fogDensity = 0.0024;
      rainIntensity = 0.9;
    }

    return {
      timeOfDayHours: this.timeOfDayHours,
      timeScale: this.timeScale,
      weather: this.weather,
      sunElevationRad,
      sunAzimuthRad,
      daylightFactor,
      wetness: this.wetness,
      rainIntensity,
      fogDensity,
      skyZenithHex,
      skyHorizonHex,
      fogColorHex,
      sunColorHex,
      ambientColorHex,
      streetLightsOn: daylightFactor < 0.34 || this.weather === "monsoon_rain",
    };
  }

  public formatClock(): string {
    const h = Math.floor(this.timeOfDayHours) % 24;
    const m = Math.floor((this.timeOfDayHours - Math.floor(this.timeOfDayHours)) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
}
