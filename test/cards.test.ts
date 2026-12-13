// Layout, text and colour rules, checked on real renders.
import assert from "node:assert/strict";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { InputError, LAYOUTS, parseCards, parseCsv, slug } from "../src/data.ts";
import { Fonts } from "../src/fonts.ts";
import { loadImage } from "../src/image.ts";
import { plan, toPng, toSvg } from "../src/render.ts";
import { contrast, PRESETS, THEMES } from "../src/style.ts";
import { fit, wrap } from "../src/text.ts";

/** A white JPEG of 32 x 32 pixels. */
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEsAAQEAAAAAAAAAAAAAAAAAAAAHAQEAAAAAAAAAAAAAAAAAAAAAEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAIAAgAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8Av4AAAAAAAP/Z", "base64");
const fonts = new Fonts();
const root = mkdtempSync(join(tmpdir(), "social-card-"));
writeFileSync(join(root, "white.jpg"), JPEG);

const LONG = "A long headline that goes on for a while because somebody pasted the whole first sentence of the article";
const CARDS: Record<string, Record<string, unknown>> = {
  headline: { kicker: "Guide", title: LONG, subtitle: "With a second sentence that is not short either, and then a bit more." },
  quote: { quote: LONG, author: "Mara Lind", role: "Build engineer" },
  stat: { kicker: "Result", value: "1,284,392", label: "requests in one hour", note: "Measured on one machine." },
  list: { kicker: "Checklist", title: "Four things to try", items: ["Cache dependencies", "Run the slowest test file on its own", "Build what changed", "Delete old steps"] },
  photo: { kicker: "Notes", title: "What a quiet week taught us", subtitle: "Short and calm.", image: "white.jpg" },
  split: { kicker: "New", title: "See every slow build on one page", subtitle: "Grouped by cause.", image: "white.jpg" },
};
const one = (card: Record<string, unknown>, more: Record<string, unknown> = {}) => parseCards({ ...more, cards: [card] })[0]!;
const problems = (card: Record<string, unknown>, preset = "og", more = {}) => plan(one(card, more), preset, fonts, root).problems;
/** `pixels` of a resvg image is a getter that copies the whole picture on every read, so it is read once, here. */
async function draw(card: Record<string, unknown>, preset: string, more = {}) {
  const image = toPng(await toSvg(plan(one(card, more), preset, fonts, root), fonts));
  return { width: image.width, height: image.height, pixels: image.pixels, png: image.asPng() };
}

test("every layout has a test card", () => assert.deepEqual(Object.keys(CARDS).sort(), Object.keys(LAYOUTS).sort()));

for (const [layout, fields] of Object.entries(CARDS)) {
  test(`${layout}: fits every preset, has its exact size and keeps the margin empty`, async () => {
    for (const [name, preset] of Object.entries(PRESETS)) {
      const card = { layout, ...fields };
      const more = { footer: "example.com", carousel: true };
      assert.deepEqual(problems(card, name, more).filter((problem) => problem.level === "error"), [], name);
      const image = await draw(card, name, more);
      const { png } = image;
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [preset.width, preset.height]);
      if (fields.image) continue;
      // Text that runs out of its box would colour pixels in the margin.
      const margin = Math.round(Math.sqrt(preset.width * preset.height) * 0.06);
      const { pixels } = image;
      const colors = new Set<number>();
      for (let y = 0; y < preset.height; y++) {
        for (let x = 0; x < preset.width; x++) {
          const inside = x >= margin && x < preset.width - margin && y >= margin && y < preset.height - margin;
          if (!inside) colors.add(pixels.readUInt32BE((y * preset.width + x) * 4));
        }
      }
      assert.equal(colors.size, 1, `${name}: something is drawn in the margin`);
    }
  });
}

test("white text stays readable on a completely white photo", async () => {
  const image = await draw({ layout: "photo", title: LONG, subtitle: "A second line.", image: "white.jpg" }, "og", { footer: "example.com" });
  // The columns left of the text show only the photo and the shade on it.
  const gray = (y: number) => image.pixels[(y * image.width + 40) * 4] ?? 0;
  const hex = (value: number) => `#${value.toString(16).padStart(2, "0").repeat(3)}`;
  let top = 0;
  while (contrast("#FFFFFF", hex(gray(top))) < 4.5) top++;
  const row = (y: number) => Array.from({ length: image.width }, (_, x) => image.pixels[(y * image.width + x) * 4] ?? 0);
  const firstText = Array.from({ length: image.height }, (_, y) => y).find((y) => Math.max(...row(y)) - gray(y) > 40) ?? 0;
  assert.ok(firstText > 100, "the photo itself is visible above the text");
  assert.ok(top <= firstText, `the shade is dark enough from row ${top}, the text starts at row ${firstText}`);
  for (let y = firstText; y < image.height; y++) assert.ok(contrast("#FFFFFF", hex(gray(y))) >= 4.5, `row ${y}`);
});

test("every theme passes the contrast rule", () => {
  for (const [name, theme] of Object.entries(THEMES)) {
    for (const color of [theme.ink, theme.muted, theme.accent]) assert.ok(contrast(color, theme.bg) >= 4.5, `${name} ${color}`);
  }
  assert.equal(contrast("#000000", "#FFFFFF"), 21);
});

test("own colours with too little contrast are an error", () => {
  const found = problems({ layout: "headline", title: "Hi" }, "og", { colors: { accent: "#EEEEEE" } });
  assert.deepEqual(found.map(({ level, at }) => [level, at]), [["error", "cards[0].theme"]]);
  assert.match(found[0]!.message, /accent #EEEEEE has a contrast of 1\.\d:1/);
});

test("long titles get smaller and are reported when the smallest size is still too big", () => {
  const style = { sizes: [90, 70, 50], weight: 800, leading: 1.1 } as const;
  const size = (text: string) => fit(fonts, text, { ...style, sizes: [...style.sizes] }, 1000, 220);
  assert.equal(size("Short title").size, 90);
  assert.ok(size(LONG.slice(0, 70)).size < 90);
  assert.equal(size(LONG.repeat(3)).fits, false);
  const found = problems({ layout: "headline", title: LONG.repeat(3) });
  assert.deepEqual(found.map(({ level, at }) => [level, at]), [["error", "cards[0].title"]]);
  assert.match(found[0]!.message, /does not fit/);
});

test("a word that is wider than the card is reported", () => {
  assert.equal(problems({ layout: "stat", value: "1234567890123456789012345", label: "x" })[0]?.at, "cards[0].value");
});

test("missing glyphs are reported with their code point", () => {
  assert.deepEqual(fonts.missing("Zażółć, Привет, κόσμε: 50% “ok” 👋 你"), ["👋", "你"]);
  const found = problems({ layout: "headline", title: "Launch 🚀" });
  assert.match(found[0]!.message, /no font has "🚀" \(U\+1F680\).*--font FILE/);
});

test("lines break at spaces, at line ends in the text and between CJK characters", () => {
  const measure = (line: string) => [...line].length;
  assert.deepEqual(wrap("one two three", 7, measure), ["one two", "three"]);
  assert.deepEqual(wrap("one\ntwo", 20, measure), ["one", "two"]);
  assert.deepEqual(wrap("春が来た。花が", 4, measure), ["春が来", "た。花が"]);
  assert.deepEqual(wrap("extraordinary x", 5, measure), ["extraordinary", "x"]);
});

test("the measured width is the drawn width", async () => {
  // One word stays on one line, in the largest size for short titles.
  const { width, height, pixels } = await draw({ layout: "headline", title: "Minimum" }, "og");
  const background = pixels.readUInt32BE(0);
  let [left, right] = [width, 0];
  for (let i = 0; i < width * height; i++) {
    if (pixels.readUInt32BE(i * 4) === background) continue;
    left = Math.min(left, i % width);
    right = Math.max(right, i % width);
  }
  const size = Math.round(168 * Math.sqrt(1200 * 630) / 1000);
  const measured = fonts.width("Minimum", size, 800, -0.028);
  assert.ok(Math.abs(right - left - measured) < size * 0.2, `drawn ${right - left}, measured ${measured}`);
});

test("a very long text is refused before any layout work", () => {
  assert.throws(() => one({ layout: "headline", title: "word ".repeat(10000) }), /cards\[0\]\.title: has 50000 characters, 500 is the most/);
});

test("text is drawn as shapes, never as markup", async () => {
  const svg = await toSvg(plan(one({ layout: "headline", title: "<script>alert(1)</script> & <b>" }), "og", fonts, root), fonts);
  assert.doesNotMatch(svg, /<script|<b>|<text/);
});

test("pictures come from the project folder only", () => {
  const outside = mkdtempSync(join(tmpdir(), "social-card-outside-"));
  writeFileSync(join(outside, "secret.jpg"), JPEG);
  symlinkSync(join(outside, "secret.jpg"), join(root, "link.jpg"));
  writeFileSync(join(root, "notes.jpg"), "not a picture");
  assert.equal(loadImage(root, "white.jpg").width, 32);
  assert.throws(() => loadImage(root, "https://example.com/a.png"), /only local files/);
  assert.throws(() => loadImage(root, "file:///etc/hostname"), /only local files/);
  assert.throws(() => loadImage(root, join(outside, "secret.jpg")), /outside the project folder/);
  assert.throws(() => loadImage(root, "link.jpg"), /outside the project folder/);
  assert.throws(() => loadImage(root, "missing.jpg"), /does not exist/);
  assert.throws(() => loadImage(root, "notes.jpg"), /not a PNG or JPEG/);
});

test("a photo that is stored sideways is reported", () => {
  const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  writeFileSync(join(root, "sideways.jpg"), Buffer.concat([JPEG.subarray(0, 2), exif, JPEG.subarray(2)]));
  assert.throws(() => loadImage(root, "sideways.jpg"), /stored sideways/);
});

test("mistakes in the file are reported together, each with its place", () => {
  const data = {
    presets: ["og", "huge"],
    colors: { bg: "red" },
    cards: [{ layout: "headline", titel: "x" }, { layout: "poster" }, { layout: "list", title: "x", items: [] }, { layout: "photo", title: "x", image: "a.png", crop: "up" }],
  };
  assert.throws(() => parseCards(data), (error: Error) => {
    assert.ok(error instanceof InputError);
    const places = error.message.split("\n").map((line) => line.split(":")[0]);
    assert.deepEqual(places, ["colors.bg", "presets", "cards[0].titel", "cards[0].title", "cards[1].layout", "cards[2].items", "cards[3].crop"]);
    return true;
  });
});

test("file names are safe and unique", () => {
  assert.equal(slug("../../etc/passwd"), "etc-passwd");
  assert.equal(slug("Żółty Straße"), "zolty-strasse");
  assert.ok(slug("word ".repeat(40)).length <= 60);
  const card = { layout: "headline", title: "Same" };
  assert.deepEqual(parseCards({ cards: [card, card] }).map(({ name }) => name), ["01-same", "02-same"]);
  assert.throws(() => parseCards({ cards: [{ ...card, name: "a/b" }, { ...card, name: "a b" }] }), /cards\[1\]\.name: "a-b" is already used by cards\[0\]/);
  assert.throws(() => parseCards({ cards: [{ ...card, name: "../.." }] }), /needs at least one letter/);
});

test("CSV cells can hold quotes, commas and line breaks", () => {
  const rows = parseCsv('layout,title,items\r\nlist,"Say ""hi"", now","a | b"\r\n\r\nheadline,"two\nlines",\r\n');
  assert.deepEqual(rows, [{ layout: "list", title: 'Say "hi", now', items: ["a", "b"] }, { layout: "headline", title: "two\nlines" }]);
  assert.throws(() => parseCsv('a\n"open'), /closing quote is missing/);
  assert.throws(() => parseCsv("a\n1,2"), /row 2: has 2 cells/);
});

test("the same input gives the same picture", async () => {
  const card = { layout: "quote", ...CARDS.quote };
  assert.deepEqual((await draw(card, "square")).png, (await draw(card, "square")).png);
});
