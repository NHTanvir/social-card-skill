// Checks a card and turns it into a PNG: element tree, then SVG with satori, then pixels with resvg.
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { Card } from "./data.ts";
import type { Fonts } from "./fonts.ts";
import { loadImage, type Picture } from "./image.ts";
import { DRAW, type Element } from "./layouts.ts";
import { contrast, MIN_CONTRAST, PRESETS } from "./style.ts";

export interface Problem {
  level: "error" | "warning";
  at: string;
  preset: string;
  message: string;
}

export interface Plan {
  card: Card;
  preset: string;
  element: Element;
  problems: Problem[];
}

/** Scripts that need no reordering or joining of letters, so that measured and drawn text are the same. */
const SIMPLE_SCRIPTS = /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]/u;

/** Lays a card out and collects everything that would make the picture wrong. Nothing is drawn yet. */
export function plan(card: Card, presetName: string, fonts: Fonts, root: string): Plan {
  const problems: Problem[] = [];
  const preset = PRESETS[presetName];
  const draw = DRAW[card.layout];
  if (!preset || !draw) throw new Error(`unknown preset or layout: ${presetName}, ${card.layout}`);
  const report = (level: Problem["level"], field: string, message: string) => void problems.push({ level, at: `${card.at}.${field}`, preset: presetName, message });

  const { kicker, title, subtitle, quote, author, role, value, label, note, footer, items, theme } = card;
  for (const [field, content] of Object.entries({ kicker, title, subtitle, quote, author, role, value, label, note, footer, items: items?.join("") })) {
    if (!content) continue;
    const missing = fonts.missing(content);
    if (missing.length > 0) {
      const shown = missing.slice(0, 8).map((char) => `"${char}" (U+${char.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")})`);
      report("error", field, `no font has ${shown.join(", ")}${missing.length > 8 ? " and more" : ""}, remove it or add a font with --font FILE`);
    } else if (SIMPLE_SCRIPTS.test(content)) {
      report("error", field, "uses a script that is not supported, only Latin, Greek, Cyrillic, Chinese, Japanese and Korean text is laid out correctly");
    }
  }
  for (const name of ["ink", "muted", "accent"] as const) {
    const ratio = contrast(theme[name], theme.bg);
    if (ratio < MIN_CONTRAST) report("error", "theme", `the colour ${name} ${theme[name]} has a contrast of ${ratio.toFixed(1)}:1 on ${theme.bg}, text needs ${MIN_CONTRAST}:1`);
  }
  let picture: Picture | undefined;
  if (card.image) {
    try {
      picture = loadImage(root, card.image);
    } catch (error) {
      report("error", "image", (error as Error).message);
    }
  }
  const content = draw({ card, preset, fonts, picture, report });
  const style = { display: "flex", width: preset.width, height: preset.height, backgroundColor: theme.bg, fontFamily: fonts.family };
  return { card, preset: presetName, problems, element: { type: "div", props: { style, children: [content] } } };
}

export async function toSvg({ element, preset }: Plan, fonts: Fonts): Promise<string> {
  const { width, height } = PRESETS[preset] as { width: number; height: number };
  return satori(element as unknown as Parameters<typeof satori>[0], { width, height, fonts: fonts.forSatori() });
}

/** Text is already drawn as paths, so system fonts are not loaded and every computer gives the same picture. */
export function toPng(svg: string) {
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render();
}
