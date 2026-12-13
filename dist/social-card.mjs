#!/usr/bin/env node

// src/cli.ts
import { mkdirSync, realpathSync as realpathSync2, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve as resolve2 } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// src/data.ts
import { readFileSync } from "node:fs";

// src/style.ts
var PRESETS = {
  og: { width: 1200, height: 630, use: "Open Graph image for link previews" },
  square: { width: 1080, height: 1080, use: "square post, 1:1" },
  portrait: { width: 1080, height: 1350, use: "portrait post or carousel, 4:5" },
  story: { width: 1080, height: 1920, use: "full-screen vertical, 9:16" },
  wide: { width: 1600, height: 900, use: "landscape post or slide, 16:9" },
  thumbnail: { width: 1280, height: 720, use: "video thumbnail, 16:9" }
};
var THEMES = {
  paper: { bg: "#FBF7F0", ink: "#1C1A17", muted: "#5E574D", accent: "#B93A0B" },
  ink: { bg: "#12141A", ink: "#F6F5F2", muted: "#A9AEBA", accent: "#FFC53D" },
  mint: { bg: "#E6F4EA", ink: "#0E2C1D", muted: "#3D5B4A", accent: "#08703C" },
  grape: { bg: "#3B1A78", ink: "#FFFFFF", muted: "#D3C4F2", accent: "#FFD84D" }
};
var MIN_CONTRAST = 4.5;
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// src/data.ts
var InputError = class extends Error {
};
var TEXT_FIELDS = ["kicker", "title", "subtitle", "quote", "author", "role", "value", "label", "note", "footer"];
var LAYOUTS = {
  headline: { required: ["title"], optional: ["kicker", "subtitle"], use: "a post or page title" },
  quote: { required: ["quote", "author"], optional: ["role"], use: "a sentence somebody said" },
  stat: { required: ["value", "label"], optional: ["kicker", "note"], use: "one number and what it means" },
  list: { required: ["title", "items"], optional: ["kicker"], use: "a title and 1 to 6 short points" },
  photo: { required: ["title", "image"], optional: ["kicker", "subtitle", "crop"], use: "text over a full-size photo" },
  split: { required: ["title", "image"], optional: ["kicker", "subtitle", "crop"], use: "text beside a photo or screenshot" }
};
var COMMON = ["layout", "name", "theme", "presets", "footer"];
var FILE_FIELDS = ["theme", "colors", "presets", "footer", "carousel", "cards"];
var CROPS = ["center", "top", "bottom", "left", "right"];
var MAX_ITEMS = 6;
var MAX_LENGTH = 500;
function loadCards(file, defaults = {}) {
  let text2;
  try {
    text2 = readFileSync(file, "utf8").replace(/^﻿/, "");
  } catch (error) {
    throw new InputError(`cannot read ${file}: ${error.code ?? error}`);
  }
  if (/\.csv$/i.test(file)) return parseCards({ cards: parseCsv(text2) }, defaults, (index) => `row ${index + 2}`);
  let data;
  try {
    data = JSON.parse(text2);
  } catch (error) {
    throw new InputError(`${file} is not valid JSON: ${error.message}`);
  }
  return parseCards(data, defaults);
}
function parseCards(data, defaults = {}, place = (index) => `cards[${index}]`) {
  if (!isObject(data)) throw new InputError('the file must be an object like { "cards": [ ... ] }');
  const problems = [];
  const say = (at, message) => void problems.push(`${at}: ${message}`);
  for (const key of Object.keys(data)) {
    if (!FILE_FIELDS.includes(key)) say(key, `unknown field, use ${FILE_FIELDS.join(", ")}`);
  }
  const colors = readColors(data.colors, say);
  const theme = readTheme(defaults.theme ?? data.theme ?? "paper", defaults.theme ? "--theme" : "theme", say);
  const presets = readPresets(defaults.presets ?? data.presets ?? ["og"], defaults.presets ? "--preset" : "presets", say);
  if (data.footer !== void 0 && (typeof data.footer !== "string" || data.footer.length > MAX_LENGTH)) say("footer", `must be text with up to ${MAX_LENGTH} characters`);
  if (data.carousel !== void 0 && typeof data.carousel !== "boolean") say("carousel", "must be true or false");
  if (!Array.isArray(data.cards) || data.cards.length === 0) say("cards", "must be a list with at least one card");
  const list2 = Array.isArray(data.cards) ? data.cards : [];
  const cards = [];
  const names = /* @__PURE__ */ new Map();
  for (const [index, raw] of list2.entries()) {
    const at = place(index);
    if (!isObject(raw)) {
      say(at, "must be an object");
      continue;
    }
    const layout = LAYOUTS[String(raw.layout)];
    if (!layout || !Object.hasOwn(LAYOUTS, String(raw.layout))) {
      say(`${at}.layout`, `${raw.layout === void 0 ? "is missing" : `unknown layout ${JSON.stringify(raw.layout)}`}, use ${Object.keys(LAYOUTS).join(", ")}`);
      continue;
    }
    const known = [...COMMON, ...layout.required, ...layout.optional];
    for (const key of Object.keys(raw)) {
      if (!known.includes(key)) say(`${at}.${key}`, `unknown field for the layout ${raw.layout}, use ${known.join(", ")}`);
    }
    for (const key of layout.required) {
      if (raw[key] === void 0) say(`${at}.${key}`, `is missing, the layout ${raw.layout} needs it`);
    }
    for (const key of [...TEXT_FIELDS, "image", "name"]) {
      const value = raw[key];
      if (value !== void 0 && (typeof value !== "string" || value.trim() === "")) say(`${at}.${key}`, "must be text that is not empty");
      else if (typeof value === "string" && value.length > MAX_LENGTH) say(`${at}.${key}`, `has ${value.length} characters, ${MAX_LENGTH} is the most`);
    }
    if (raw.items !== void 0 && !isItems(raw.items)) say(`${at}.items`, `must be a list of 1 to ${MAX_ITEMS} texts with up to ${MAX_LENGTH} characters`);
    if (raw.crop !== void 0 && !CROPS.includes(String(raw.crop))) say(`${at}.crop`, `must be one of ${CROPS.join(", ")}`);
    const card = {
      at,
      layout: String(raw.layout),
      theme: { ...raw.theme === void 0 ? theme : readTheme(raw.theme, `${at}.theme`, say), ...colors },
      presets: raw.presets === void 0 ? presets : readPresets(raw.presets, `${at}.presets`, say),
      name: ""
    };
    for (const key of TEXT_FIELDS) if (typeof raw[key] === "string") card[key] = clean(raw[key]);
    if (card.footer === void 0 && typeof data.footer === "string" && data.footer.trim()) card.footer = clean(data.footer);
    if (isItems(raw.items)) card.items = raw.items.map(clean);
    if (typeof raw.image === "string") card.image = raw.image;
    if (typeof raw.crop === "string") card.crop = raw.crop;
    if (data.carousel === true) card.number = `${index + 1}/${list2.length}`;
    const position = String(index + 1).padStart(2, "0");
    card.name = typeof raw.name === "string" ? slug(raw.name) : [position, slug(card.title ?? card.quote ?? card.label ?? "")].filter(Boolean).join("-");
    if (card.name === "") say(`${at}.name`, "needs at least one letter from a to z or a digit");
    else if (names.has(card.name)) say(`${at}.name`, `"${card.name}" is already used by ${names.get(card.name)}`);
    names.set(card.name, at);
    cards.push(card);
  }
  if (problems.length > 0) throw new InputError(problems.join("\n"));
  return cards;
}
var LETTERS = { \u0142: "l", \u00F8: "o", \u0111: "d", \u0131: "i", \u00DF: "ss", \u00E6: "ae", \u0153: "oe" };
function slug(text2) {
  const plain = text2.toLowerCase().normalize("NFKD").replace(new RegExp("\\p{M}", "gu"), "").replace(/[łøđıßæœ]/g, (letter) => LETTERS[letter] ?? "");
  const name = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return name.length <= 60 ? name : name.slice(0, 61).replace(/-[^-]*$/, "").slice(0, 60);
}
var clean = (text2) => text2.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").trim();
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isItems = (value) => Array.isArray(value) && value.length > 0 && value.length <= MAX_ITEMS && value.every((item) => typeof item === "string" && item.trim() !== "" && item.length <= MAX_LENGTH);
function readTheme(value, at, say) {
  const theme = typeof value === "string" && Object.hasOwn(THEMES, value) ? THEMES[value] : void 0;
  if (!theme) say(at, `unknown theme ${JSON.stringify(value)}, use ${Object.keys(THEMES).join(", ")}`);
  return theme ?? { bg: "#FFFFFF", ink: "#000000", muted: "#000000", accent: "#000000" };
}
function readPresets(value, at, say) {
  const list2 = Array.isArray(value) ? value : [value];
  const unknown = list2.filter((name) => typeof name !== "string" || !Object.hasOwn(PRESETS, name));
  if (list2.length === 0) say(at, "must name at least one preset");
  for (const name of unknown) say(at, `unknown preset ${JSON.stringify(name)}, use ${Object.keys(PRESETS).join(", ")}`);
  return [...new Set(list2)].filter((name) => !unknown.includes(name));
}
function readColors(value, say) {
  if (value === void 0) return {};
  if (!isObject(value)) {
    say("colors", 'must be an object like { "accent": "#B93A0B" }');
    return {};
  }
  for (const [key, color] of Object.entries(value)) {
    if (!["bg", "ink", "muted", "accent"].includes(key)) say(`colors.${key}`, "unknown colour, use bg, ink, muted, accent");
    else if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) say(`colors.${key}`, "must look like #1A2B3C");
  }
  return value;
}
function parseCsv(text2) {
  const [header, ...rows] = splitCsv(text2);
  if (!header) throw new InputError("the CSV file is empty");
  const names = header.map((name) => name.trim());
  return rows.map((cells, index) => {
    if (cells.length > names.length) throw new InputError(`row ${index + 2}: has ${cells.length} cells, the header has ${names.length}`);
    const row = {};
    for (const [i, cell] of cells.entries()) {
      const name = names[i] ?? "";
      if (cell.trim() === "") continue;
      row[name] = name === "items" || name === "presets" ? cell.split("|").map((part) => part.trim()).filter(Boolean) : cell;
    }
    return row;
  });
}
function splitCsv(text2) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text2.length; i++) {
    const char = text2[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text2[i + 1] === '"') cell += text2[++i];
      else quoted = false;
    } else if (char === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") endRow();
    else if (char !== "\r") cell += char;
  }
  if (quoted) throw new InputError("the CSV file ends inside a quoted cell, a closing quote is missing");
  endRow();
  return rows;
}

// src/fonts.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { createRequire } from "node:module";
import { inflateSync } from "node:zlib";
var SUBSETS = ["latin", "latin-ext", "cyrillic", "cyrillic-ext", "greek", "greek-ext", "vietnamese"];
var Fonts = class {
  #faces = { 500: [], 800: [] };
  constructor(extra = []) {
    const { resolve: resolve3 } = createRequire(import.meta.url);
    for (const weight of [500, 800]) {
      for (const subset of SUBSETS) {
        const file = resolve3(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`);
        this.#faces[weight].push(readFace(`inter-${subset}`, readFileSync2(file)));
      }
    }
    for (const [index, file] of extra.entries()) {
      const face = loadExtra(`extra-${index}`, file);
      this.#faces[500].push(face);
      this.#faces[800].push(face);
    }
  }
  /** The value for CSS `font-family`: every face, in the order in which they are tried. */
  get family() {
    return this.#faces[500].map((face) => face.name).join(", ");
  }
  forSatori() {
    return [500, 800].flatMap(
      (weight) => this.#faces[weight].map(({ name, data }) => ({ name, data, weight, style: "normal" }))
    );
  }
  /** Width of a line of text in pixels, with `tracking` in em added after each character. */
  width(text2, size, weight, tracking = 0) {
    let em = 0;
    for (const char of text2) em += this.#advance(char, weight) + tracking;
    return em * size;
  }
  #advance(char, weight) {
    const code = char.codePointAt(0) ?? 0;
    for (const face of this.#faces[weight]) {
      const glyph = face.glyphs.get(code);
      if (glyph !== void 0) return face.advance(glyph);
    }
    return 1;
  }
  /** The characters of a text that no font can draw. */
  missing(text2) {
    const found = /* @__PURE__ */ new Set();
    for (const char of text2) {
      const code = char.codePointAt(0) ?? 0;
      if (!/\s/.test(char) && !this.#faces[800].some((face) => face.glyphs.has(code))) found.add(char);
    }
    return [...found];
  }
};
function loadExtra(name, file) {
  try {
    return readFace(name, readFileSync2(file));
  } catch (error) {
    throw new Error(`--font ${file}: ${error.message}`);
  }
}
function readFace(name, data) {
  const tables = readTables(data);
  const table = (tag) => {
    const found = tables.get(tag);
    if (!found) throw new Error(`not a usable font, it has no "${tag}" table`);
    return found;
  };
  const unitsPerEm = table("head").readUInt16BE(18);
  const metrics = table("hhea").readUInt16BE(34);
  const widths = table("hmtx");
  return {
    name,
    data,
    glyphs: readCharacters(table("cmap")),
    advance: (glyph) => widths.readUInt16BE(Math.min(glyph, metrics - 1) * 4) / unitsPerEm
  };
}
function readTables(data) {
  const kind = data.toString("latin1", 0, 4);
  const tables = /* @__PURE__ */ new Map();
  if (kind === "wOFF") {
    for (let i = 0, at = 44; i < data.readUInt16BE(12); i++, at += 20) {
      const offset = data.readUInt32BE(at + 4);
      const packed = data.readUInt32BE(at + 8);
      const size = data.readUInt32BE(at + 12);
      const raw = data.subarray(offset, offset + packed);
      const tag = data.toString("latin1", at, at + 4);
      if (["head", "hhea", "hmtx", "cmap"].includes(tag)) {
        tables.set(tag, packed < size ? inflateSync(raw, { maxOutputLength: size }) : raw);
      }
    }
  } else if (kind === "\0\0\0" || kind === "OTTO" || kind === "true") {
    for (let i = 0, at = 12; i < data.readUInt16BE(4); i++, at += 16) {
      const offset = data.readUInt32BE(at + 8);
      tables.set(data.toString("latin1", at, at + 4), data.subarray(offset, offset + data.readUInt32BE(at + 12)));
    }
  } else {
    throw new Error("this is not a TTF, OTF or WOFF file (WOFF2 files and TTC collections can't be used)");
  }
  return tables;
}
function readCharacters(cmap) {
  const glyphs = /* @__PURE__ */ new Map();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const at = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0, p = at + 16; g < cmap.readUInt32BE(at + 12); g++, p += 12) {
        const [start, end, first] = [cmap.readUInt32BE(p), cmap.readUInt32BE(p + 4), cmap.readUInt32BE(p + 8)];
        for (let code = start; code <= Math.min(end, 1114111); code++) glyphs.set(code, first + code - start);
      }
    } else if (format === 4) {
      const size = cmap.readUInt16BE(at + 6);
      for (let s = 0; s < size; s += 2) {
        const end = cmap.readUInt16BE(at + 14 + s);
        const start = cmap.readUInt16BE(at + 16 + size + s);
        const delta = cmap.readUInt16BE(at + 16 + 2 * size + s);
        const slot = at + 16 + 3 * size + s;
        const range = cmap.readUInt16BE(slot);
        for (let code = start; code <= end && code < 65535; code++) {
          const found = range === 0 ? code : cmap.readUInt16BE(slot + range + (code - start) * 2);
          const glyph = range !== 0 && found === 0 ? 0 : found + delta & 65535;
          if (glyph !== 0) glyphs.set(code, glyph);
        }
      }
    }
  }
  if (glyphs.size === 0) throw new Error("not a usable font, it has no Unicode character table");
  return glyphs;
}

// src/render.ts
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";

// src/image.ts
import { readFileSync as readFileSync3, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
function loadImage(root, path) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(path) || path.startsWith("//")) throw new Error("only local files are allowed, save the picture in the project folder");
  let file;
  let data;
  const folder = realpathSync(root);
  try {
    file = realpathSync(resolve(folder, path));
  } catch {
    throw new Error(`${path} does not exist in the project folder`);
  }
  const inside = relative(folder, file);
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new Error(`${path} is outside the project folder`);
  try {
    data = readFileSync3(file);
  } catch (error) {
    throw new Error(`cannot read ${path}: ${error.code}`);
  }
  const png = data.length > 24 && data.readUInt32BE(0) === 2303741511;
  const size = png ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : jpegSize(data);
  if (!size?.width || !size.height) throw new Error(`${path} is not a PNG or JPEG picture`);
  if ("rotated" in size) throw new Error(`${path} is stored sideways with a rotation flag, save an upright copy`);
  return { ...size, src: `data:image/${png ? "png" : "jpeg"};base64,${data.toString("base64")}` };
}
function jpegSize(data) {
  if (data.length < 4 || data.readUInt16BE(0) !== 65496) return void 0;
  let rotated = false;
  let at = 2;
  while (at + 9 < data.length && data[at] === 255) {
    const marker = data[at + 1] ?? 0;
    const isFrame = marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker);
    if (isFrame) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), ...rotated && { rotated } };
    if (marker === 255) at += 1;
    else {
      const end = at + 2 + data.readUInt16BE(at + 2);
      if (marker === 225 && data.toString("latin1", at + 4, at + 10) === "Exif\0\0") rotated ||= isRotated(data.subarray(at + 10, end));
      at = end;
    }
  }
  return void 0;
}
function isRotated(tiff) {
  if (tiff.length < 8) return false;
  const little = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at) => at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < u16(start); i++) {
    const entry = start + 2 + i * 12;
    if (u16(entry) === 274) return u16(entry + 8) > 1;
  }
  return false;
}

// src/text.ts
var CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
var PIECES = new RegExp(`[${CJK}][\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\u300D\u300F\uFF09]*|[^\\s${CJK}]+`, "gu");
function wrap(text2, width, measure) {
  const lines2 = [];
  for (const paragraph of text2.split("\n")) {
    let line = "";
    let end = 0;
    for (const match of paragraph.matchAll(PIECES)) {
      const gap = line !== "" && match.index > end ? " " : "";
      end = match.index + match[0].length;
      if (line === "" || measure(line + gap + match[0]) <= width) line += gap + match[0];
      else {
        lines2.push(line);
        line = match[0];
      }
    }
    lines2.push(line);
  }
  return lines2;
}
function fit(fonts, text2, style, width, height) {
  let result;
  for (const size of style.sizes) {
    const measure = (line) => fonts.width(line, size, style.weight, style.tracking);
    let lines2 = wrap(text2, width, measure);
    if (style.balance) lines2 = balance(text2, width, lines2, measure);
    const lineHeight = Math.round(size * style.leading);
    const total = lineHeight * lines2.length;
    const fits = total <= height && lines2.length <= (style.maxLines ?? Number.POSITIVE_INFINITY) && lines2.every((line) => measure(line) <= width);
    result = { lines: lines2, size, lineHeight, height: total, fits };
    if (fits) return result;
  }
  if (!result) throw new Error("the size ladder is empty");
  return result;
}
function balance(text2, width, lines2, measure) {
  if (lines2.length < 2) return lines2;
  let low = width / 2;
  let high = width;
  let best = lines2;
  while (high - low > 4) {
    const middle = (low + high) / 2;
    const tried = wrap(text2, middle, measure);
    if (tried.length === lines2.length && tried.every((line) => measure(line) <= middle)) {
      best = tried;
      high = middle;
    } else low = middle;
  }
  return best;
}

// src/layouts.ts
var TITLE = { sizes: [104, 94, 84, 75, 67, 60, 54], weight: 800, leading: 1.08, tracking: -0.028, balance: true, maxLines: 6 };
var SHORT_TITLE = [168, 146, 124];
var SIDE_TITLE = { ...TITLE, sizes: [78, 70, 63, 56, 50, 45] };
var SUBTITLE = { sizes: [37, 33, 29], weight: 500, leading: 1.4, tracking: -5e-3, balance: true };
var QUOTE = { sizes: [74, 66, 59, 52, 46, 41], weight: 500, leading: 1.24, tracking: -0.02, balance: true };
var VALUE = { sizes: [330, 285, 245, 210, 180, 150, 125], weight: 800, leading: 1.06, tracking: -0.045, maxLines: 1 };
var LABEL = { sizes: [58, 52, 46, 40], weight: 800, leading: 1.15, tracking: -0.02, balance: true };
var LIST_TITLE = { ...TITLE, sizes: [74, 66, 59, 52, 46] };
var ITEM = { sizes: [44, 40, 36, 32, 28], weight: 500, leading: 1.3, tracking: -0.01, balance: true };
var KICKER = { sizes: [25, 22], weight: 800, leading: 1.2, tracking: 0.06, maxLines: 1 };
var SMALL = { sizes: [28, 25], weight: 500, leading: 1.3, maxLines: 1 };
var PAD = 78;
var GAP = 42;
var unit = ({ preset }) => Math.sqrt(preset.width * preset.height) / 1e3;
function box(style, ...children) {
  return { type: "div", props: { style: { display: "flex", flexShrink: 0, boxSizing: "border-box", ...style }, children: children.filter((child) => child !== void 0) } };
}
function text(scene, field, value, style, color, width, height) {
  const sizes = style.sizes.map((size) => Math.round(size * unit(scene)));
  const fitted = fit(scene.fonts, value, { ...style, sizes }, width, height);
  if (!fitted.fits) tooLong(scene, field, value);
  return lines(fitted, style, color);
}
function tooLong(scene, field, value) {
  scene.report("error", field, `does not fit the layout ${scene.card.layout}, also not in the smallest size (${value.length} characters), shorten it`);
}
function lines(fitted, style, color) {
  const { size, lineHeight, height } = fitted;
  const line = { height: lineHeight, lineHeight: `${lineHeight}px`, whiteSpace: "pre" };
  const look = { flexDirection: "column", color, fontSize: size, fontWeight: style.weight, letterSpacing: `${(style.tracking ?? 0) * size}px` };
  return { height, element: box(look, ...fitted.lines.map((content) => box(line, content))) };
}
function kicker(scene, width, theme) {
  if (!scene.card.kicker) return void 0;
  const u = unit(scene);
  const [x, y] = [Math.round(20 * u), Math.round(11 * u)];
  const label = text(scene, "kicker", scene.card.kicker.toUpperCase(), KICKER, theme.bg, width - 2 * x, 100 * u);
  const pill = box({ padding: `${y}px ${x}px`, backgroundColor: theme.accent, borderRadius: Math.round(10 * u) }, label.element);
  return { height: label.height + 2 * y, element: box({}, pill) };
}
function footer(scene, width, theme) {
  const { card, fonts } = scene;
  if (!card.footer && !card.number) return void 0;
  const size = Math.round(28 * unit(scene));
  const numberWidth = card.number ? fonts.width(card.number, size, 800) + size : 0;
  const left = card.footer ? text(scene, "footer", card.footer, SMALL, theme.muted, width - numberWidth, 100) : void 0;
  const height = Math.round(size * 1.3);
  const right = card.number ? box({ color: theme.ink, fontSize: size, fontWeight: 800, lineHeight: `${height}px` }, card.number) : void 0;
  return { height, element: box({ justifyContent: "space-between", alignItems: "center", height }, left?.element ?? box({}), right) };
}
function page(scene, width, height, main2) {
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
    box({ flexDirection: "column", flexGrow: 1, flexShrink: 1, justifyContent: "center" }, ...main2(inner, room)),
    bottom?.element
  );
}
function heading(scene, style, width, height, theme) {
  const { title = "", subtitle } = scene.card;
  const gap = Math.round(26 * unit(scene));
  const below = subtitle ? text(scene, "subtitle", subtitle, SUBTITLE, theme.muted, width, height * 0.36) : void 0;
  const sizes = style === TITLE && title.length <= 24 ? [...SHORT_TITLE, ...style.sizes] : style.sizes;
  const above = text(scene, "title", title, { ...style, sizes }, theme.ink, width, height - (below ? below.height + gap : 0));
  return {
    height: above.height + (below ? below.height + gap : 0),
    element: box({ flexDirection: "column" }, above.element, below && box({ marginTop: gap }, below.element))
  };
}
function image(scene, width, height) {
  const { picture } = scene;
  if (!picture) return box({ width, height });
  const scale = Math.max(width / picture.width, height / picture.height);
  if (scale > 1.5) {
    scene.report("warning", "image", `is ${picture.width}x${picture.height}, too small for the ${Math.round(width)}x${Math.round(height)} area, it will look soft`);
  }
  return { type: "img", props: { src: picture.src, width, height, style: { width, height, objectFit: "cover", objectPosition: scene.card.crop ?? "center", flexShrink: 0 } } };
}
var headline = (scene) => page(scene, scene.preset.width, scene.preset.height, (width, height) => [heading(scene, TITLE, width, height, scene.card.theme).element]);
function quote(scene) {
  const { card, preset } = scene;
  const u = unit(scene);
  return page(scene, preset.width, preset.height, (width, height) => {
    const mark = Math.round(190 * u);
    const markHeight = Math.round(mark * 0.54);
    const bar = Math.round(52 * u);
    const gap = Math.round(34 * u);
    const credit = width - bar - gap;
    const author = text(scene, "author", card.author ?? "", { ...SMALL, sizes: [34, 30], weight: 800 }, card.theme.ink, credit, 100 * u);
    const role = card.role ? text(scene, "role", card.role, SMALL, card.theme.muted, credit, 100 * u) : void 0;
    const room = height - markHeight - gap - author.height - (role?.height ?? 0);
    return [
      box({ height: markHeight, fontSize: mark, lineHeight: `${mark}px`, fontWeight: 800, color: card.theme.accent, marginLeft: -0.06 * mark }, "\u201C"),
      text(scene, "quote", card.quote ?? "", QUOTE, card.theme.ink, width, room).element,
      box(
        { marginTop: gap, alignItems: "center" },
        box({ width: bar, height: Math.max(4, Math.round(6 * u)), backgroundColor: card.theme.accent, marginRight: Math.round(gap * 0.7) }),
        box({ flexDirection: "column" }, author.element, role?.element)
      )
    ];
  });
}
function stat(scene) {
  const { card, preset } = scene;
  const u = unit(scene);
  return page(scene, preset.width, preset.height, (width, height) => {
    const gap = Math.round(30 * u);
    const label = text(scene, "label", card.label ?? "", LABEL, card.theme.ink, width, height * 0.36);
    const note = card.note ? text(scene, "note", card.note, SUBTITLE, card.theme.muted, width, height * 0.25) : void 0;
    const room = height - label.height - gap - (note ? note.height + gap : 0);
    return [
      text(scene, "value", card.value ?? "", VALUE, card.theme.accent, width, room).element,
      box({ marginTop: gap }, label.element),
      ...note ? [box({ marginTop: gap }, note.element)] : []
    ];
  });
}
function list(scene) {
  const { card, preset, fonts } = scene;
  const u = unit(scene);
  const items = card.items ?? [];
  return page(scene, preset.width, preset.height, (width, height) => {
    const title = text(scene, "title", card.title ?? "", LIST_TITLE, card.theme.ink, width, height * 0.36);
    const below = Math.round(38 * u);
    const room = height - title.height - below;
    let rows = [];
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
            box({ marginTop: Math.round((side - row.lineHeight) / 2) }, lines(row, ITEM, card.theme.ink).element)
          );
        })
      )
    ];
  });
}
var SCRIM = 0.6;
var SHADE = [0, 0.04, 0.16, 0.36, 0.62, 0.86, 1].map((part) => `rgba(0,0,0,${(part * SCRIM).toFixed(3)})`).join(", ");
function photo(scene) {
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
      bottom && box({ flexDirection: "column", marginTop: gap }, bottom.element)
    )
  );
}
function split(scene) {
  const { width, height } = scene.preset;
  const beside = width > height;
  const [imageWidth, imageHeight] = beside ? [Math.round(width * 0.44), height] : [width, Math.round(height * 0.46)];
  const words = page(scene, beside ? width - imageWidth : width, beside ? height : height - imageHeight, (inner, room) => [
    heading(scene, SIDE_TITLE, inner, room, scene.card.theme).element
  ]);
  const picture = image(scene, imageWidth, imageHeight);
  return box({ width, height, flexDirection: beside ? "row" : "column" }, ...beside ? [words, picture] : [picture, words]);
}
var DRAW = { headline, quote, stat, list, photo, split };

// src/render.ts
var SIMPLE_SCRIPTS = /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]/u;
function plan(card, presetName, fonts, root) {
  const problems = [];
  const preset = PRESETS[presetName];
  const draw = DRAW[card.layout];
  if (!preset || !draw) throw new Error(`unknown preset or layout: ${presetName}, ${card.layout}`);
  const report = (level, field, message) => void problems.push({ level, at: `${card.at}.${field}`, preset: presetName, message });
  const { kicker: kicker2, title, subtitle, quote: quote2, author, role, value, label, note, footer: footer2, items, theme } = card;
  for (const [field, content2] of Object.entries({ kicker: kicker2, title, subtitle, quote: quote2, author, role, value, label, note, footer: footer2, items: items?.join("") })) {
    if (!content2) continue;
    const missing = fonts.missing(content2);
    if (missing.length > 0) {
      const shown = missing.slice(0, 8).map((char) => `"${char}" (U+${char.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")})`);
      report("error", field, `no font has ${shown.join(", ")}${missing.length > 8 ? " and more" : ""}, remove it or add a font with --font FILE`);
    } else if (SIMPLE_SCRIPTS.test(content2)) {
      report("error", field, "uses a script that is not supported, only Latin, Greek, Cyrillic, Chinese, Japanese and Korean text is laid out correctly");
    }
  }
  for (const name of ["ink", "muted", "accent"]) {
    const ratio = contrast(theme[name], theme.bg);
    if (ratio < MIN_CONTRAST) report("error", "theme", `the colour ${name} ${theme[name]} has a contrast of ${ratio.toFixed(1)}:1 on ${theme.bg}, text needs ${MIN_CONTRAST}:1`);
  }
  let picture;
  if (card.image) {
    try {
      picture = loadImage(root, card.image);
    } catch (error) {
      report("error", "image", error.message);
    }
  }
  const content = draw({ card, preset, fonts, picture, report });
  const style = { display: "flex", width: preset.width, height: preset.height, backgroundColor: theme.bg, fontFamily: fonts.family };
  return { card, preset: presetName, problems, element: { type: "div", props: { style, children: [content] } } };
}
async function toSvg({ element, preset }, fonts) {
  const { width, height } = PRESETS[preset];
  return satori(element, { width, height, fonts: fonts.forSatori() });
}
function toPng(svg) {
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render();
}

// src/cli.ts
var HELP = `Usage: social-card-skill COMMAND [options]

  render FILE   check the cards in a .json or .csv file and write one PNG per card and preset
  lint FILE     only check: text that does not fit, missing glyphs, pictures, contrast
  list          show the presets, layouts with their fields, and themes

  --out DIR       output folder (default: cards)
  --root DIR      project folder for pictures (default: the folder of FILE)
  --preset NAMES  presets for cards that name none, separated by commas
  --theme NAME    theme for cards that name none
  --font FILE     extra TTF, OTF or WOFF font for characters that Inter lacks, can be repeated
  --json          lint: print the findings as JSON
  --version, --help

Exit codes: 0 fine, 1 a card has an error and was not written, 2 wrong use or unreadable input.`;
var OPTIONS = {
  out: { type: "string" },
  root: { type: "string" },
  preset: { type: "string" },
  theme: { type: "string" },
  font: { type: "string", multiple: true },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" }
};
async function main(args) {
  let parsed;
  try {
    parsed = parse(args);
  } catch (error) {
    console.error(`${error.message}
Run with --help to see the options.`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, file, ...rest] = positionals;
  if (values.version) return print("0.1.0");
  if (values.help || command === "help") return print(HELP);
  if (command === "list" && !file) return print(describe());
  if (command !== "render" && command !== "lint" || !file || rest.length > 0) {
    console.error(HELP);
    return 2;
  }
  try {
    const presets = values.preset?.split(",").map((name) => name.trim()).filter(Boolean);
    const cards = loadCards(file, { presets, theme: values.theme });
    const fonts = loadFonts(values.font);
    const root = values.root ?? dirname(resolve2(file));
    const plans = cards.flatMap((card) => card.presets.map((preset) => plan(card, preset, fonts, root)));
    return command === "lint" ? lint(plans, values.json === true) : await render(plans, fonts, values.out ?? "cards");
  } catch (error) {
    const system = error.code;
    if (!(error instanceof InputError) && system === void 0) throw error;
    console.error(error.message);
    return 2;
  }
}
var parse = (args) => parseArgs({ args, options: OPTIONS, allowPositionals: true });
function loadFonts(files) {
  try {
    return new Fonts(files);
  } catch (error) {
    throw new InputError(error.message);
  }
}
function print(text2) {
  console.log(text2);
  return 0;
}
var show = ({ level, at, preset, message }) => `${level}: ${at} (${preset}): ${message}`;
function lint(plans, json) {
  const problems = plans.flatMap((one) => one.problems);
  const errors = problems.filter((problem) => problem.level === "error").length;
  if (json) console.log(JSON.stringify(problems, null, 2));
  else {
    for (const problem of problems) console.log(show(problem));
    console.log(`${plans.length} image(s) checked: ${errors} error(s), ${problems.length - errors} warning(s)`);
  }
  return errors > 0 ? 1 : 0;
}
async function render(plans, fonts, out) {
  let written = 0;
  mkdirSync(out, { recursive: true });
  for (const one of plans) {
    for (const problem of one.problems) console.error(show(problem));
    if (one.problems.some((problem) => problem.level === "error")) continue;
    const image2 = toPng(await toSvg(one, fonts));
    const path = join(out, `${one.card.name}-${one.preset}.png`);
    const temporary = join(out, `.${one.card.name}-${one.preset}.${process.pid}.tmp`);
    writeFileSync(temporary, image2.asPng(), { flag: "wx" });
    renameSync(temporary, path);
    console.log(`${path}  ${image2.width}x${image2.height}`);
    written++;
  }
  console.log(`${written} of ${plans.length} image(s) written`);
  return written === plans.length ? 0 : 1;
}
function describe() {
  const presets = Object.entries(PRESETS).map(([name, { width, height, use }]) => `  ${name.padEnd(10)} ${`${width}x${height}`.padEnd(10)} ${use}`);
  const layouts = Object.entries(LAYOUTS).map(([name, { required, optional, use }]) => `  ${name.padEnd(10)} ${required.join(", ")}${optional.length ? ` [${optional.join(", ")}]` : ""}  (${use})`);
  return ["Presets", ...presets, "", "Layouts: fields [optional fields]", ...layouts, "", `Themes
  ${Object.keys(THEMES).join(", ")}`].join("\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync2(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
export {
  main
};
