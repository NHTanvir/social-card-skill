// Reads TTF, OTF and WOFF files: which characters a font has and how wide they are.
// Cards are laid out from these numbers, so a missing glyph or a long title is known before drawing.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { inflateSync } from "node:zlib";

export type Weight = 500 | 800;

interface Face {
  name: string;
  data: Buffer;
  glyphs: Map<number, number>;
  advance(glyph: number): number;
}

/** Inter is split into files by script, so the bundled fonts are a chain of faces, not one. */
const SUBSETS = ["latin", "latin-ext", "cyrillic", "cyrillic-ext", "greek", "greek-ext", "vietnamese"];

export class Fonts {
  readonly #faces: Record<Weight, Face[]> = { 500: [], 800: [] };

  constructor(extra: string[] = []) {
    const { resolve } = createRequire(import.meta.url);
    for (const weight of [500, 800] as const) {
      for (const subset of SUBSETS) {
        const file = resolve(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`);
        this.#faces[weight].push(readFace(`inter-${subset}`, readFileSync(file)));
      }
    }
    for (const [index, file] of extra.entries()) {
      const face = loadExtra(`extra-${index}`, file);
      this.#faces[500].push(face);
      this.#faces[800].push(face);
    }
  }

  /** The value for CSS `font-family`: every face, in the order in which they are tried. */
  get family(): string {
    return this.#faces[500].map((face) => face.name).join(", ");
  }

  forSatori() {
    return ([500, 800] as const).flatMap((weight) =>
      this.#faces[weight].map(({ name, data }) => ({ name, data, weight, style: "normal" as const })),
    );
  }

  /** Width of a line of text in pixels, with `tracking` in em added after each character. */
  width(text: string, size: number, weight: Weight, tracking = 0): number {
    let em = 0;
    for (const char of text) em += this.#advance(char, weight) + tracking;
    return em * size;
  }

  #advance(char: string, weight: Weight): number {
    const code = char.codePointAt(0) ?? 0;
    for (const face of this.#faces[weight]) {
      const glyph = face.glyphs.get(code);
      if (glyph !== undefined) return face.advance(glyph);
    }
    return 1;
  }

  /** The characters of a text that no font can draw. */
  missing(text: string): string[] {
    const found = new Set<string>();
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      if (!/\s/.test(char) && !this.#faces[800].some((face) => face.glyphs.has(code))) found.add(char);
    }
    return [...found];
  }
}

function loadExtra(name: string, file: string): Face {
  try {
    return readFace(name, readFileSync(file));
  } catch (error) {
    throw new Error(`--font ${file}: ${(error as Error).message}`);
  }
}

function readFace(name: string, data: Buffer): Face {
  const tables = readTables(data);
  const table = (tag: string): Buffer => {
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
    advance: (glyph) => widths.readUInt16BE(Math.min(glyph, metrics - 1) * 4) / unitsPerEm,
  };
}

function readTables(data: Buffer): Map<string, Buffer> {
  const kind = data.toString("latin1", 0, 4);
  const tables = new Map<string, Buffer>();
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
  } else if (kind === "\0\x01\0\0" || kind === "OTTO" || kind === "true") {
    for (let i = 0, at = 12; i < data.readUInt16BE(4); i++, at += 16) {
      const offset = data.readUInt32BE(at + 8);
      tables.set(data.toString("latin1", at, at + 4), data.subarray(offset, offset + data.readUInt32BE(at + 12)));
    }
  } else {
    throw new Error("this is not a TTF, OTF or WOFF file (WOFF2 files and TTC collections can't be used)");
  }
  return tables;
}

/** Character code to glyph number, from a `cmap` table in format 4 or 12. */
function readCharacters(cmap: Buffer): Map<number, number> {
  const glyphs = new Map<number, number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const at = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0, p = at + 16; g < cmap.readUInt32BE(at + 12); g++, p += 12) {
        const [start, end, first] = [cmap.readUInt32BE(p), cmap.readUInt32BE(p + 4), cmap.readUInt32BE(p + 8)];
        for (let code = start; code <= Math.min(end, 0x10ffff); code++) glyphs.set(code, first + code - start);
      }
    } else if (format === 4) {
      const size = cmap.readUInt16BE(at + 6);
      for (let s = 0; s < size; s += 2) {
        const end = cmap.readUInt16BE(at + 14 + s);
        const start = cmap.readUInt16BE(at + 16 + size + s);
        const delta = cmap.readUInt16BE(at + 16 + 2 * size + s);
        const slot = at + 16 + 3 * size + s;
        const range = cmap.readUInt16BE(slot);
        for (let code = start; code <= end && code < 0xffff; code++) {
          const found = range === 0 ? code : cmap.readUInt16BE(slot + range + (code - start) * 2);
          const glyph = range !== 0 && found === 0 ? 0 : (found + delta) & 0xffff;
          if (glyph !== 0) glyphs.set(code, glyph);
        }
      }
    }
  }
  if (glyphs.size === 0) throw new Error("not a usable font, it has no Unicode character table");
  return glyphs;
}
