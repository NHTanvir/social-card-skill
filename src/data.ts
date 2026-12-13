// Reads cards from JSON or CSV and checks them. Every problem is collected, with the place where it is.
import { readFileSync } from "node:fs";
import { PRESETS, THEMES, type Theme } from "./style.ts";

/** Wrong use or unreadable input. The command ends with exit code 2. */
export class InputError extends Error {}

const TEXT_FIELDS = ["kicker", "title", "subtitle", "quote", "author", "role", "value", "label", "note", "footer"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

export interface Card extends Partial<Record<TextField, string>> {
  /** Where the card is in the input, for messages. */
  at: string;
  layout: string;
  theme: Theme;
  presets: string[];
  /** File name without preset and extension. */
  name: string;
  /** "2/7" in a carousel. */
  number?: string;
  items?: string[];
  image?: string;
  /** The side of the picture to keep when it is cropped. */
  crop?: string;
}

export const LAYOUTS: Record<string, { required: string[]; optional: string[]; use: string }> = {
  headline: { required: ["title"], optional: ["kicker", "subtitle"], use: "a post or page title" },
  quote: { required: ["quote", "author"], optional: ["role"], use: "a sentence somebody said" },
  stat: { required: ["value", "label"], optional: ["kicker", "note"], use: "one number and what it means" },
  list: { required: ["title", "items"], optional: ["kicker"], use: "a title and 1 to 6 short points" },
  photo: { required: ["title", "image"], optional: ["kicker", "subtitle", "crop"], use: "text over a full-size photo" },
  split: { required: ["title", "image"], optional: ["kicker", "subtitle", "crop"], use: "text beside a photo or screenshot" },
};
const COMMON = ["layout", "name", "theme", "presets", "footer"];
const FILE_FIELDS = ["theme", "colors", "presets", "footer", "carousel", "cards"];
const CROPS = ["center", "top", "bottom", "left", "right"];
const MAX_ITEMS = 6;
const MAX_LENGTH = 500;

export interface Defaults {
  theme?: string | undefined;
  presets?: string[] | undefined;
}

/** Reads a .json or .csv file. `defaults` come from the command line and win over the file's own defaults. */
export function loadCards(file: string, defaults: Defaults = {}): Card[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8").replace(/^﻿/, "");
  } catch (error) {
    throw new InputError(`cannot read ${file}: ${(error as NodeJS.ErrnoException).code ?? error}`);
  }
  if (/\.csv$/i.test(file)) return parseCards({ cards: parseCsv(text) }, defaults, (index) => `row ${index + 2}`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new InputError(`${file} is not valid JSON: ${(error as Error).message}`);
  }
  return parseCards(data, defaults);
}

export function parseCards(data: unknown, defaults: Defaults = {}, place = (index: number) => `cards[${index}]`): Card[] {
  if (!isObject(data)) throw new InputError('the file must be an object like { "cards": [ ... ] }');
  const problems: string[] = [];
  const say = (at: string, message: string) => void problems.push(`${at}: ${message}`);
  for (const key of Object.keys(data)) {
    if (!FILE_FIELDS.includes(key)) say(key, `unknown field, use ${FILE_FIELDS.join(", ")}`);
  }
  const colors = readColors(data.colors, say);
  const theme = readTheme(defaults.theme ?? data.theme ?? "paper", defaults.theme ? "--theme" : "theme", say);
  const presets = readPresets(defaults.presets ?? data.presets ?? ["og"], defaults.presets ? "--preset" : "presets", say);
  if (data.footer !== undefined && (typeof data.footer !== "string" || data.footer.length > MAX_LENGTH)) say("footer", `must be text with up to ${MAX_LENGTH} characters`);
  if (data.carousel !== undefined && typeof data.carousel !== "boolean") say("carousel", "must be true or false");
  if (!Array.isArray(data.cards) || data.cards.length === 0) say("cards", "must be a list with at least one card");

  const list: unknown[] = Array.isArray(data.cards) ? data.cards : [];
  const cards: Card[] = [];
  const names = new Map<string, string>();
  for (const [index, raw] of list.entries()) {
    const at = place(index);
    if (!isObject(raw)) {
      say(at, "must be an object");
      continue;
    }
    const layout = LAYOUTS[String(raw.layout)];
    if (!layout || !Object.hasOwn(LAYOUTS, String(raw.layout))) {
      say(`${at}.layout`, `${raw.layout === undefined ? "is missing" : `unknown layout ${JSON.stringify(raw.layout)}`}, use ${Object.keys(LAYOUTS).join(", ")}`);
      continue;
    }
    const known = [...COMMON, ...layout.required, ...layout.optional];
    for (const key of Object.keys(raw)) {
      if (!known.includes(key)) say(`${at}.${key}`, `unknown field for the layout ${raw.layout}, use ${known.join(", ")}`);
    }
    for (const key of layout.required) {
      if (raw[key] === undefined) say(`${at}.${key}`, `is missing, the layout ${raw.layout} needs it`);
    }
    for (const key of [...TEXT_FIELDS, "image", "name"]) {
      const value = raw[key];
      if (value !== undefined && (typeof value !== "string" || value.trim() === "")) say(`${at}.${key}`, "must be text that is not empty");
      else if (typeof value === "string" && value.length > MAX_LENGTH) say(`${at}.${key}`, `has ${value.length} characters, ${MAX_LENGTH} is the most`);
    }
    if (raw.items !== undefined && !isItems(raw.items)) say(`${at}.items`, `must be a list of 1 to ${MAX_ITEMS} texts with up to ${MAX_LENGTH} characters`);
    if (raw.crop !== undefined && !CROPS.includes(String(raw.crop))) say(`${at}.crop`, `must be one of ${CROPS.join(", ")}`);

    const card: Card = {
      at,
      layout: String(raw.layout),
      theme: { ...(raw.theme === undefined ? theme : readTheme(raw.theme, `${at}.theme`, say)), ...colors },
      presets: raw.presets === undefined ? presets : readPresets(raw.presets, `${at}.presets`, say),
      name: "",
    };
    for (const key of TEXT_FIELDS) if (typeof raw[key] === "string") card[key] = clean(raw[key]);
    if (card.footer === undefined && typeof data.footer === "string" && data.footer.trim()) card.footer = clean(data.footer);
    if (isItems(raw.items)) card.items = raw.items.map(clean);
    if (typeof raw.image === "string") card.image = raw.image;
    if (typeof raw.crop === "string") card.crop = raw.crop;
    if (data.carousel === true) card.number = `${index + 1}/${list.length}`;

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

const LETTERS: Record<string, string> = { ł: "l", ø: "o", đ: "d", ı: "i", ß: "ss", æ: "ae", œ: "oe" };

/** A file name made of a-z, 0-9 and "-" only, so it can't leave the output folder. */
export function slug(text: string): string {
  const plain = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[łøđıßæœ]/g, (letter) => LETTERS[letter] ?? "");
  const name = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return name.length <= 60 ? name : name.slice(0, 61).replace(/-[^-]*$/, "").slice(0, 60);
}

const clean = (text: string): string => text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").trim();
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isItems = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.length <= MAX_ITEMS && value.every((item) => typeof item === "string" && item.trim() !== "" && item.length <= MAX_LENGTH);

type Say = (at: string, message: string) => void;

function readTheme(value: unknown, at: string, say: Say): Theme {
  const theme = typeof value === "string" && Object.hasOwn(THEMES, value) ? THEMES[value] : undefined;
  if (!theme) say(at, `unknown theme ${JSON.stringify(value)}, use ${Object.keys(THEMES).join(", ")}`);
  return theme ?? { bg: "#FFFFFF", ink: "#000000", muted: "#000000", accent: "#000000" };
}

function readPresets(value: unknown, at: string, say: Say): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const unknown = list.filter((name) => typeof name !== "string" || !Object.hasOwn(PRESETS, name));
  if (list.length === 0) say(at, "must name at least one preset");
  for (const name of unknown) say(at, `unknown preset ${JSON.stringify(name)}, use ${Object.keys(PRESETS).join(", ")}`);
  return [...new Set(list)].filter((name): name is string => !unknown.includes(name));
}

function readColors(value: unknown, say: Say): Partial<Theme> {
  if (value === undefined) return {};
  if (!isObject(value)) {
    say("colors", 'must be an object like { "accent": "#B93A0B" }');
    return {};
  }
  for (const [key, color] of Object.entries(value)) {
    if (!["bg", "ink", "muted", "accent"].includes(key)) say(`colors.${key}`, "unknown colour, use bg, ink, muted, accent");
    else if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) say(`colors.${key}`, "must look like #1A2B3C");
  }
  return value as Partial<Theme>;
}

/** Rows of a CSV file as objects. Empty cells are left out; `items` and `presets` are split at "|". */
export function parseCsv(text: string): Record<string, unknown>[] {
  const [header, ...rows] = splitCsv(text);
  if (!header) throw new InputError("the CSV file is empty");
  const names = header.map((name) => name.trim());
  return rows.map((cells, index) => {
    if (cells.length > names.length) throw new InputError(`row ${index + 2}: has ${cells.length} cells, the header has ${names.length}`);
    const row: Record<string, unknown> = {};
    for (const [i, cell] of cells.entries()) {
      const name = names[i] ?? "";
      if (cell.trim() === "") continue;
      row[name] = name === "items" || name === "presets" ? cell.split("|").map((part) => part.trim()).filter(Boolean) : cell;
    }
    return row;
  });
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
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
