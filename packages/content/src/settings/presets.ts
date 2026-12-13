import { z } from "zod";

export const GraphicsPresetIdSchema = z.enum([
  "low",
  "medium",
  "high",
  "ultra",
  "cinematic",
  "custom",
]);
export type GraphicsPresetId = z.infer<typeof GraphicsPresetIdSchema>;

export const GraphicsSettingsSchema = z.object({
  preset: GraphicsPresetIdSchema,
  renderScale: z.number().min(0.5).max(2.0),
  shadowMapSize: z.union([z.literal(0), z.literal(512), z.literal(1024), z.literal(2048), z.literal(4096)]),
  drawDistanceM: z.number().min(180).max(1200),
  vegetationDensity: z.number().min(0.25).max(1.0),
  pedestrianCount: z.number().int().min(4).max(36),
  trafficCount: z.number().int().min(2).max(14),
  antialias: z.boolean(),
  fogEnabled: z.boolean(),
  preferredBackend: z.enum(["auto", "webgpu", "webgl2"]),
});
export type GraphicsSettings = z.infer<typeof GraphicsSettingsSchema>;

export const GRAPHICS_PRESETS: Record<Exclude<GraphicsPresetId, "custom">, GraphicsSettings> = {
  low: {
    preset: "low",
    renderScale: 0.75,
    shadowMapSize: 512,
    drawDistanceM: 320,
    vegetationDensity: 0.4,
    pedestrianCount: 8,
    trafficCount: 3,
    antialias: false,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  medium: {
    preset: "medium",
    renderScale: 1.0,
    shadowMapSize: 1024,
    drawDistanceM: 520,
    vegetationDensity: 0.7,
    pedestrianCount: 16,
    trafficCount: 6,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  high: {
    preset: "high",
    renderScale: 1.0,
    shadowMapSize: 2048,
    drawDistanceM: 760,
    vegetationDensity: 0.62,
    pedestrianCount: 24,
    trafficCount: 9,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  ultra: {
    preset: "ultra",
    renderScale: 1.25,
    shadowMapSize: 2048,
    drawDistanceM: 960,
    vegetationDensity: 1.0,
    pedestrianCount: 30,
    trafficCount: 12,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  cinematic: {
    preset: "cinematic",
    renderScale: 1.5,
    shadowMapSize: 4096,
    drawDistanceM: 1200,
    vegetationDensity: 1.0,
    pedestrianCount: 36,
    trafficCount: 14,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
};

export interface OutfitPreset {
  id: string;
  name: string;
  jacketColor: string;
  pantsColor: string;
  accentColor: string;
  costCredits: number;
  unlockedByDefault: boolean;
}

export const OUTFIT_PRESETS: readonly OutfitPreset[] = [
  {
    id: "outfit_campus_default",
    name: "H-12 Everyday Linen",
    jacketColor: "#334756",
    pantsColor: "#26292e",
    accentColor: "#d99b43",
    costCredits: 0,
    unlockedByDefault: true,
  },
  {
    id: "outfit_windbreaker",
    name: "Margalla Olive Windbreaker",
    jacketColor: "#4f6448",
    pantsColor: "#2e2b27",
    accentColor: "#e8dfd1",
    costCredits: 150,
    unlockedByDefault: false,
  },
  {
    id: "outfit_engineer_jacket",
    name: "Circuits Field Jacket",
    jacketColor: "#8c4a32",
    pantsColor: "#22262b",
    accentColor: "#e6b86a",
    costCredits: 300,
    unlockedByDefault: false,
  },
  {
    id: "outfit_studio_coat",
    name: "Atelier Sandstone Coat",
    jacketColor: "#b8a386",
    pantsColor: "#252423",
    accentColor: "#3e523c",
    costCredits: 450,
    unlockedByDefault: false,
  },
  {
    id: "outfit_campus_woman_casual",
    name: "H-12 Scholar Casual (Alt)",
    jacketColor: "#506458",
    pantsColor: "#2b2f36",
    accentColor: "#d4923a",
    costCredits: 0,
    unlockedByDefault: true,
  },
  {
    id: "outfit_campus_woman_formal",
    name: "Margalla Blazer Ensemble",
    jacketColor: "#7e463b",
    pantsColor: "#232529",
    accentColor: "#e6dbc9",
    costCredits: 180,
    unlockedByDefault: false,
  },
];

export interface KeyBindings {
  forward: string;
  backward: string;
  left: string;
  right: string;
  sprint: string;
  jump: string;
  crouch: string;
  interact: string;
  vehicle: string;
  camera: string;
  map: string;
  photo: string;
  recover: string;
}

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  forward: "KeyW",
  backward: "KeyS",
  left: "KeyA",
  right: "KeyD",
  sprint: "ShiftLeft",
  jump: "Space",
  crouch: "KeyC",
  interact: "KeyE",
  vehicle: "KeyF",
  camera: "KeyV",
  map: "KeyM",
  photo: "KeyP",
  recover: "KeyR",
};

export interface AudioSettings {
  muted: boolean;
  masterVolume: number;
  ambienceVolume: number;
  sfxVolume: number;
  musicVolume: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muted: false,
  masterVolume: 0.75,
  ambienceVolume: 0.65,
  sfxVolume: 0.85,
  musicVolume: 0.4,
};

export interface AccessibilitySettings {
  subtitles: boolean;
  highContrastHud: boolean;
  reducedMotion: boolean;
  uiScale: number;
  mouseSensitivity: number;
  invertY: boolean;
}

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  subtitles: true,
  highContrastHud: false,
  reducedMotion: false,
  uiScale: 1.0,
  mouseSensitivity: 1.0,
  invertY: false,
};
