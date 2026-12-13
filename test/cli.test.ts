// The command line, run as a program from the committed bundle.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const repo = join(import.meta.dirname, "..");
const folder = () => mkdtempSync(join(tmpdir(), "social-card-cli-"));
function run(cwd: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(repo, "dist/social-card.mjs"), ...args], { cwd, encoding: "utf8" });
  return { status, stdout, stderr };
}
const write = (dir: string, name: string, content: unknown) => writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content));

test("the example has no findings", () => {
  const { status, stdout } = run(repo, "lint", "examples/cards.json");
  assert.equal(stdout, "12 image(s) checked: 0 error(s), 0 warning(s)\n");
  assert.equal(status, 0);
});

test("a CSV file gives one image per row and preset", () => {
  const dir = folder();
  write(dir, "posts.csv", "﻿name,layout,title\r\nfirst,headline,First post\r\nsecond,headline,Second post\r\n");
  const { status, stdout } = run(dir, "render", "posts.csv", "--preset", "og,square", "--theme", "mint", "--out", "out");
  assert.equal(status, 0);
  assert.deepEqual(readdirSync(join(dir, "out")).sort(), ["first-og.png", "first-square.png", "second-og.png", "second-square.png"]);
  assert.match(stdout, /first-square\.png {2}1080x1080\n/);
});

test("a card with an error is not written, the others are", () => {
  const dir = folder();
  write(dir, "cards.json", { cards: [{ layout: "headline", title: "Party 🎉" }, { layout: "headline", title: "Fine" }] });
  const { status, stdout, stderr } = run(dir, "render", "cards.json");
  assert.equal(status, 1);
  assert.deepEqual(readdirSync(join(dir, "cards")), ["02-fine-og.png"]);
  assert.match(stderr, /error: cards\[0\]\.title \(og\): no font has "🎉"/);
  assert.match(stdout, /1 of 2 image\(s\) written/);
});

test("lint prints JSON for an agent and ends with 1 on errors", () => {
  const dir = folder();
  write(dir, "cards.json", { cards: [{ layout: "photo", title: "Hi", image: "../x.png" }] });
  const { status, stdout } = run(dir, "lint", "cards.json", "--json");
  assert.equal(status, 1);
  assert.deepEqual(JSON.parse(stdout).map((found: { level: string; at: string; preset: string }) => [found.level, found.at, found.preset]), [["error", "cards[0].image", "og"]]);
});

test("a link in the output folder is replaced, not followed", () => {
  const dir = folder();
  mkdirSync(join(dir, "out"));
  write(dir, "precious.txt", "keep me");
  symlinkSync(join(dir, "precious.txt"), join(dir, "out", "a-og.png"));
  write(dir, "cards.json", { cards: [{ name: "a", layout: "headline", title: "Hi" }] });
  assert.equal(run(dir, "render", "cards.json", "--out", "out").status, 0);
  assert.equal(readFileSync(join(dir, "precious.txt"), "utf8"), "keep me");
  assert.ok(lstatSync(join(dir, "out", "a-og.png")).isFile());
});

test("wrong use ends with 2 and writes nothing", () => {
  const dir = folder();
  write(dir, "broken.json", "{");
  write(dir, "cards.json", { cards: [{ layout: "headline", title: "Hi" }] });
  write(dir, "font.ttf", "not a font");
  const cases: [string[], RegExp][] = [
    [["render", "missing.json"], /cannot read missing\.json: ENOENT/],
    [["render", "broken.json"], /broken\.json is not valid JSON/],
    [["render", "cards.json", "--preset", "poster"], /--preset: unknown preset "poster", use og, /],
    [["render", "cards.json", "--theme", "constructor"], /--theme: unknown theme/],
    [["render", "cards.json", "--font", "font.ttf"], /--font font\.ttf: this is not a TTF, OTF or WOFF file/],
    [["render", "cards.json", "--quiet"], /Unknown option '--quiet'/],
    [["publish", "cards.json"], /Usage:/],
    [[], /Usage:/],
  ];
  for (const [args, message] of cases) {
    const { status, stderr } = run(dir, ...args);
    assert.equal(status, 2, args.join(" "));
    assert.match(stderr, message);
  }
  assert.ok(!existsSync(join(dir, "cards")));
});

test("list names the presets, layouts and themes", () => {
  const { status, stdout } = run(folder(), "list");
  assert.equal(status, 0);
  for (const word of ["og", "1200x630", "portrait", "1080x1350", "headline", "grape"]) assert.ok(stdout.includes(word), word);
});

test("an extra font fills in for missing characters", () => {
  const dir = folder();
  write(dir, "cards.json", { cards: [{ layout: "headline", title: "\u5B57 is a character" }] });
  assert.match(run(dir, "lint", "cards.json").stdout, /no font has "\u5B57"/);
  writeFileSync(join(dir, "extra.ttf"), fontWith(0x5b57));
  assert.equal(run(dir, "lint", "cards.json", "--font", "extra.ttf").stdout, "1 image(s) checked: 0 error(s), 0 warning(s)\n");
});

/** The four tables the checker reads, for a font with one character. */
function fontWith(code: number): Buffer {
  const head = Buffer.alloc(54);
  head.writeUInt16BE(1000, 18);
  const hhea = Buffer.alloc(36);
  hhea.writeUInt16BE(2, 34);
  const hmtx = Buffer.from([3, 232, 0, 0, 3, 232, 0, 0]);
  const cmap = Buffer.alloc(40);
  cmap.writeUInt16BE(1, 2);
  cmap.writeUInt32BE(12, 8);
  cmap.writeUInt16BE(12, 12);
  for (const [at, value] of [[16, 28], [24, 1], [28, code], [32, code], [36, 1]] as const) cmap.writeUInt32BE(value, at);
  const tables = { cmap, head, hhea, hmtx };
  const header = Buffer.alloc(12 + 4 * 16);
  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(4, 4);
  let offset = header.length;
  for (const [index, [tag, data]] of Object.entries(tables).entries()) {
    header.write(tag, 12 + index * 16, "latin1");
    header.writeUInt32BE(offset, 12 + index * 16 + 8);
    header.writeUInt32BE(data.length, 12 + index * 16 + 12);
    offset += data.length;
  }
  return Buffer.concat([header, ...Object.values(tables)]);
}
