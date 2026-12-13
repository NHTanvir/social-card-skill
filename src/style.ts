// Image sizes, colour themes and the contrast rule they must pass.

export interface Preset {
  width: number;
  height: number;
  use: string;
}

export const PRESETS: Record<string, Preset> = {
  og: { width: 1200, height: 630, use: "Open Graph image for link previews" },
  square: { width: 1080, height: 1080, use: "square post, 1:1" },
  portrait: { width: 1080, height: 1350, use: "portrait post or carousel, 4:5" },
  story: { width: 1080, height: 1920, use: "full-screen vertical, 9:16" },
  wide: { width: 1600, height: 900, use: "landscape post or slide, 16:9" },
  thumbnail: { width: 1280, height: 720, use: "video thumbnail, 16:9" },
};

export interface Theme {
  bg: string;
  ink: string;
  muted: string;
  accent: string;
}

export const THEMES: Record<string, Theme> = {
  paper: { bg: "#FBF7F0", ink: "#1C1A17", muted: "#5E574D", accent: "#B93A0B" },
  ink: { bg: "#12141A", ink: "#F6F5F2", muted: "#A9AEBA", accent: "#FFC53D" },
  mint: { bg: "#E6F4EA", ink: "#0E2C1D", muted: "#3D5B4A", accent: "#08703C" },
  grape: { bg: "#3B1A78", ink: "#FFFFFF", muted: "#D3C4F2", accent: "#FFD84D" },
};

/** Text must reach this contrast with its background (WCAG AA for normal text). */
export const MIN_CONTRAST = 4.5;

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
