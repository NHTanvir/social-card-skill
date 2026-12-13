// Breaks text into lines and picks the largest size at which it fits.
import type { Fonts, Weight } from "./fonts.ts";

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
/** A line may break at spaces and between CJK characters, but not before closing punctuation. */
const PIECES = new RegExp(`[${CJK}][、。，．！？：；」』）]*|[^\\s${CJK}]+`, "gu");

/** Puts as many words on each line as fit. A word that is wider than the line gets a line of its own. */
export function wrap(text: string, width: number, measure: (line: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let end = 0;
    for (const match of paragraph.matchAll(PIECES)) {
      const gap = line !== "" && match.index > end ? " " : "";
      end = match.index + match[0].length;
      if (line === "" || measure(line + gap + match[0]) <= width) line += gap + match[0];
      else {
        lines.push(line);
        line = match[0];
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface TextStyle {
  /** Sizes to try, largest first. */
  sizes: number[];
  weight: Weight;
  /** Line height as a multiple of the size. */
  leading: number;
  /** Letter spacing in em. */
  tracking?: number;
  maxLines?: number;
  /** Make the lines of a title similarly long instead of leaving one word on the last line. */
  balance?: boolean;
}

export interface Fitted {
  lines: string[];
  size: number;
  lineHeight: number;
  height: number;
  fits: boolean;
}

/** The largest size of the ladder at which the text fits the box; the smallest with `fits: false` otherwise. */
export function fit(fonts: Fonts, text: string, style: TextStyle, width: number, height: number): Fitted {
  let result: Fitted | undefined;
  for (const size of style.sizes) {
    const measure = (line: string) => fonts.width(line, size, style.weight, style.tracking);
    let lines = wrap(text, width, measure);
    if (style.balance) lines = balance(text, width, lines, measure);
    const lineHeight = Math.round(size * style.leading);
    const total = lineHeight * lines.length;
    const fits = total <= height && lines.length <= (style.maxLines ?? Number.POSITIVE_INFINITY) && lines.every((line) => measure(line) <= width);
    result = { lines, size, lineHeight, height: total, fits };
    if (fits) return result;
  }
  if (!result) throw new Error("the size ladder is empty");
  return result;
}

function balance(text: string, width: number, lines: string[], measure: (line: string) => number): string[] {
  if (lines.length < 2) return lines;
  let low = width / 2;
  let high = width;
  let best = lines;
  while (high - low > 4) {
    const middle = (low + high) / 2;
    const tried = wrap(text, middle, measure);
    if (tried.length === lines.length && tried.every((line) => measure(line) <= middle)) {
      best = tried;
      high = middle;
    } else low = middle;
  }
  return best;
}
