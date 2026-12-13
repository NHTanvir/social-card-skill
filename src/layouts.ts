// The layouts. Each one returns an element tree for satori. Lines are broken here, not by satori,
// so what was measured is what is drawn. All sizes are for an area of 1000 x 1000 and scale with the preset.
import type { Card } from "./data.ts";
import type { Fonts } from "./fonts.ts";
import type { Picture } from "./image.ts";
import type { Preset, Theme } from "./style.ts";
import { fit, type Fitted, type TextStyle } from "./text.ts";

type Style = Record<string, string | number>;

export interface Element {
  type: "div" | "img";
  props: { style: Style; children?: (Element | string)[]; src?: string; width?: number; height?: number };
}

export interface Scene {
  card: Card;
  preset: Preset;
  fonts: Fonts;
  picture?: Picture | undefined;
  report(level: "error" | "warning", field: string, message: string): void;
}

const TITLE: TextStyle = { sizes: [104, 94, 84, 75, 67, 60, 54], weight: 800, leading: 1.08, tracking: -0.028, balance: true, maxLines: 6 };
/** Tried first for a title of one to four words, which would look lost in the normal sizes. */
const SHORT_TITLE = [168, 146, 124];
const SIDE_TITLE: TextStyle = { ...TITLE, sizes: [78, 70, 63, 56, 50, 45] };
const SUBTITLE: TextStyle = { sizes: [37, 33, 29], weight: 500, leading: 1.4, tracking: -0.005, balance: true };
const QUOTE: TextStyle = { sizes: [74, 66, 59, 52, 46, 41], weight: 500, leading: 1.24, tracking: -0.02, balance: true };
const VALUE: TextStyle = { sizes: [330, 285, 245, 210, 180, 150, 125], weight: 800, leading: 1.06, tracking: -0.045, maxLines: 1 };
const LABEL: TextStyle = { sizes: [58, 52, 46, 40], weight: 800, leading: 1.15, tracking: -0.02, balance: true };
const LIST_TITLE: TextStyle = { ...TITLE, sizes: [74, 66, 59, 52, 46] };
const ITEM: TextStyle = { sizes: [44, 40, 36, 32, 28], weight: 500, leading: 1.3, tracking: -0.01, balance: true };
const KICKER: TextStyle = { sizes: [25, 22], weight: 800, leading: 1.2, tracking: 0.06, maxLines: 1 };
const SMALL: TextStyle = { sizes: [28, 25], weight: 500, leading: 1.3, maxLines: 1 };

const PAD = 78;
const GAP = 42;

const unit = ({ preset }: Scene): number => Math.sqrt(preset.width * preset.height) / 1000;

function box(style: Style, ...children: (Element | string | undefined)[]): Element {
  return { type: "div", props: { style: { display: "flex", flexShrink: 0, boxSizing: "border-box", ...style }, children: children.filter((child) => child !== undefined) } };
}

interface Block {
  element: Element;
  height: number;
}

/** A text block in the largest size that fits. Reports the field when even the smallest size does not. */
function text(scene: Scene, field: string, value: string, style: TextStyle, color: string, width: number, height: number): Block {
  const sizes = style.sizes.map((size) => Math.round(size * unit(scene)));
  const fitted = fit(scene.fonts, value, { ...style, sizes }, width, height);
  if (!fitted.fits) tooLong(scene, field, value);
  return lines(fitted, style, color);
}

function tooLong(scene: Scene, field: string, value: string): void {
  scene.report("error", field, `does not fit the layout ${scene.card.layout}, also not in the smallest size (${value.length} characters), shorten it`);
}

function lines(fitted: Fitted, style: TextStyle, color: string): Block {
  const { size, lineHeight, height } = fitted;
  const line = { height: lineHeight, lineHeight: `${lineHeight}px`, whiteSpace: "pre" };
  const look = { flexDirection: "column", color, fontSize: size, fontWeight: style.weight, letterSpacing: `${(style.tracking ?? 0) * size}px` };
  return { height, element: box(look, ...fitted.lines.map((content) => box(line, content))) };
}

function kicker(scene: Scene, width: number, theme: Theme): Block | undefined {
  if (!scene.card.kicker) return undefined;
  const u = unit(scene);
  const [x, y] = [Math.round(20 * u), Math.round(11 * u)];
  const label = text(scene, "kicker", scene.card.kicker.toUpperCase(), KICKER, theme.bg, width - 2 * x, 100 * u);
  const pill = box({ padding: `${y}px ${x}px`, backgroundColor: theme.accent, borderRadius: Math.round(10 * u) }, label.element);
  return { height: label.height + 2 * y, element: box({}, pill) };
}

/** Site name or handle on the left, "2/7" on the right. */
function footer(scene: Scene, width: number, theme: Theme): Block | undefined {
  const { card, fonts } = scene;
  if (!card.footer && !card.number) return undefined;
  const size = Math.round(28 * unit(scene));
  const numberWidth = card.number ? fonts.width(card.number, size, 800) + size : 0;
  const left = card.footer ? text(scene, "footer", card.footer, SMALL, theme.muted, width - numberWidth, 100) : undefined;
  const height = Math.round(size * 1.3);
  const right = card.number ? box({ color: theme.ink, fontSize: size, fontWeight: 800, lineHeight: `${height}px` }, card.number) : undefined;
  return { height, element: box({ justifyContent: "space-between", alignItems: "center", height }, left?.element ?? box({}), right) };
}

/** Kicker at the top, footer at the bottom, and the main blocks with equal gaps in the middle. */
function page(scene: Scene, width: number, height: number, main: (width: number, height: number) => Element[]): Element {
  const u = unit(scene);
  const pad = Math.round(PAD * u);
  const inner = width - 2 * pad;
  const top = kicker(scene, inner, scene.card.theme);
  const bottom = footer(scene, inner, scene.card.theme);
  const gap = Math.round(GAP * u);
  const room = height - 2 * pad - (top ? top.height + gap : 0) - (bottom ? bottom.height + gap : 0);
  return box(
    { flexDirection: "column", width, height, padding: pad },
    top?.element,
    box({ flexDirection: "column", flexGrow: 1, flexShrink: 1, justifyContent: "center" }, ...main(inner, room)),
    bottom?.element,
  );
}

/** A title with an optional subtitle below it. The subtitle may take a third of the height. */
function heading(scene: Scene, style: TextStyle, width: number, height: number, theme: Theme): Block {
  const { title = "", subtitle } = scene.card;
  const gap = Math.round(26 * unit(scene));
  const below = subtitle ? text(scene, "subtitle", subtitle, SUBTITLE, theme.muted, width, height * 0.36) : undefined;
  const sizes = style === TITLE && title.length <= 24 ? [...SHORT_TITLE, ...style.sizes] : style.sizes;
  const above = text(scene, "title", title, { ...style, sizes }, theme.ink, width, height - (below ? below.height + gap : 0));
  return {
    height: above.height + (below ? below.height + gap : 0),
    element: box({ flexDirection: "column" }, above.element, below && box({ marginTop: gap }, below.element)),
  };
}

function image(scene: Scene, width: number, height: number): Element {
  const { picture } = scene;
  if (!picture) return box({ width, height });
  const scale = Math.max(width / picture.width, height / picture.height);
  if (scale > 1.5) {
    scene.report("warning", "image", `is ${picture.width}x${picture.height}, too small for the ${Math.round(width)}x${Math.round(height)} area, it will look soft`);
  }
  return { type: "img", props: { src: picture.src, width, height, style: { width, height, objectFit: "cover", objectPosition: scene.card.crop ?? "center", flexShrink: 0 } } };
}

const headline = (scene: Scene): Element =>
  page(scene, scene.preset.width, scene.preset.height, (width, height) => [heading(scene, TITLE, width, height, scene.card.theme).element]);

function quote(scene: Scene): Element {
  const { card, preset } = scene;
  const u = unit(scene);
  return page(scene, preset.width, preset.height, (width, height) => {
    const mark = Math.round(190 * u);
    const markHeight = Math.round(mark * 0.54);
    const bar = Math.round(52 * u);
    const gap = Math.round(34 * u);
    const credit = width - bar - gap;
    const author = text(scene, "author", card.author ?? "", { ...SMALL, sizes: [34, 30], weight: 800 }, card.theme.ink, credit, 100 * u);
    const role = card.role ? text(scene, "role", card.role, SMALL, card.theme.muted, credit, 100 * u) : undefined;
    const room = height - markHeight - gap - author.height - (role?.height ?? 0);
    return [
      box({ height: markHeight, fontSize: mark, lineHeight: `${mark}px`, fontWeight: 800, color: card.theme.accent, marginLeft: -0.06 * mark }, "“"),
      text(scene, "quote", card.quote ?? "", QUOTE, card.theme.ink, width, room).element,
      box(
        { marginTop: gap, alignItems: "center" },
        box({ width: bar, height: Math.max(4, Math.round(6 * u)), backgroundColor: card.theme.accent, marginRight: Math.round(gap * 0.7) }),
        box({ flexDirection: "column" }, author.element, role?.element),
      ),
    ];
  });
}

function stat(scene: Scene): Element {
  const { card, preset } = scene;
  const u = unit(scene);
  return page(scene, preset.width, preset.height, (width, height) => {
    const gap = Math.round(30 * u);
    const label = text(scene, "label", card.label ?? "", LABEL, card.theme.ink, width, height * 0.36);
    const note = card.note ? text(scene, "note", card.note, SUBTITLE, card.theme.muted, width, height * 0.25) : undefined;
    const room = height - label.height - gap - (note ? note.height + gap : 0);
    return [
      text(scene, "value", card.value ?? "", VALUE, card.theme.accent, width, room).element,
      box({ marginTop: gap }, label.element),
      ...(note ? [box({ marginTop: gap }, note.element)] : []),
    ];
  });
}

function list(scene: Scene): Element {
  const { card, preset, fonts } = scene;
  const u = unit(scene);
  const items = card.items ?? [];
  return page(scene, preset.width, preset.height, (width, height) => {
    const title = text(scene, "title", card.title ?? "", LIST_TITLE, card.theme.ink, width, height * 0.36);
    const below = Math.round(38 * u);
    const room = height - title.height - below;
    // All points get the same size: the largest one at which the whole list fits.
    let rows: Fitted[] = [];
    let fits = false;
    for (const size of ITEM.sizes.map((value) => Math.round(value * u))) {
      rows = items.map((item) => fit(fonts, item, { ...ITEM, sizes: [size] }, width - size * 2.1, room));
      fits = rows.every((row) => row.fits) && rows.reduce((sum, row) => sum + Math.max(row.height, size * 1.5), 0) + size * 0.55 * (rows.length - 1) <= room;
      if (fits) break;
    }
    if (!fits) tooLong(scene, "items", items.join(" "));
    return [
      title.element,
      box(
        { flexDirection: "column", marginTop: below },
        ...rows.map((row, index) => {
          const side = Math.round(row.size * 1.5);
          const badge = { width: side, height: side, borderRadius: side / 2, backgroundColor: card.theme.accent, color: card.theme.bg };
          const digit = { alignItems: "center", justifyContent: "center", fontSize: Math.round(row.size * 0.78), fontWeight: 800 };
          return box(
            { marginTop: index === 0 ? 0 : Math.round(row.size * 0.55) },
            box({ ...badge, ...digit, marginRight: Math.round(row.size * 0.6) }, String(index + 1)),
            box({ marginTop: Math.round((side - row.lineHeight) / 2) }, lines(row, ITEM, card.theme.ink).element),
          );
        }),
      ),
    ];
  });
}

/** Black at this strength gives white text a contrast above 5:1 on any photo, also on a white one. */
const SCRIM = 0.6;
/** The shade starts slowly, so that no edge is visible in the photo. */
const SHADE = [0, 0.04, 0.16, 0.36, 0.62, 0.86, 1].map((part) => `rgba(0,0,0,${(part * SCRIM).toFixed(3)})`).join(", ");

function photo(scene: Scene): Element {
  const { card, preset } = scene;
  const u = unit(scene);
  const pad = Math.round(PAD * u);
  const gap = Math.round(GAP * u);
  const inner = preset.width - 2 * pad;
  const white = { ...card.theme, ink: "#FFFFFF", muted: "#FFFFFF" };
  const top = kicker(scene, inner, card.theme);
  const bottom = footer(scene, inner, white);
  const room = preset.height - 2 * pad - (top ? top.height + gap : 0) - (bottom ? bottom.height + gap : 0);
  const words = heading(scene, TITLE, inner, Math.min(room, preset.height * 0.62), white);
  const dark = Math.min(preset.height, words.height + (bottom ? bottom.height + gap : 0) + pad + Math.round(gap / 2));
  const fade = Math.min(preset.height - dark, Math.round(380 * u));
  const layer = { position: "absolute", left: 0, width: preset.width };
  return box(
    { width: preset.width, height: preset.height, position: "relative" },
    box({ ...layer, top: 0, height: preset.height }, image(scene, preset.width, preset.height)),
    box({ ...layer, bottom: dark, height: fade, backgroundImage: `linear-gradient(to bottom, ${SHADE})` }),
    box({ ...layer, bottom: 0, height: dark, backgroundColor: `rgba(0,0,0,${SCRIM})` }),
    box(
      { ...layer, bottom: 0, flexDirection: "column", padding: `0px ${pad}px ${pad}px ${pad}px` },
      top && box({ marginBottom: gap }, top.element),
      words.element,
      bottom && box({ flexDirection: "column", marginTop: gap }, bottom.element),
    ),
  );
}

function split(scene: Scene): Element {
  const { width, height } = scene.preset;
  const beside = width > height;
  const [imageWidth, imageHeight] = beside ? [Math.round(width * 0.44), height] : [width, Math.round(height * 0.46)];
  const words = page(scene, beside ? width - imageWidth : width, beside ? height : height - imageHeight, (inner, room) => [
    heading(scene, SIDE_TITLE, inner, room, scene.card.theme).element,
  ]);
  const picture = image(scene, imageWidth, imageHeight);
  return box({ width, height, flexDirection: beside ? "row" : "column" }, ...(beside ? [words, picture] : [picture, words]));
}

export const DRAW: Record<string, (scene: Scene) => Element> = { headline, quote, stat, list, photo, split };
