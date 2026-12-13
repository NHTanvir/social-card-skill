#!/usr/bin/env node
import { mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { InputError, LAYOUTS, loadCards } from "./data.ts";
import { Fonts } from "./fonts.ts";
import { plan, type Plan, toPng, toSvg } from "./render.ts";
import { PRESETS, THEMES } from "./style.ts";

const HELP = `Usage: social-card-skill COMMAND [options]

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

const OPTIONS = {
  out: { type: "string" },
  root: { type: "string" },
  preset: { type: "string" },
  theme: { type: "string" },
  font: { type: "string", multiple: true },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" },
} as const;

export async function main(args: string[]): Promise<number> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(args);
  } catch (error) {
    console.error(`${(error as Error).message}\nRun with --help to see the options.`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, file, ...rest] = positionals;
  if (values.version) return print("0.1.0");
  if (values.help || command === "help") return print(HELP);
  if (command === "list" && !file) return print(describe());
  if ((command !== "render" && command !== "lint") || !file || rest.length > 0) {
    console.error(HELP);
    return 2;
  }
  try {
    const presets = values.preset?.split(",").map((name) => name.trim()).filter(Boolean);
    const cards = loadCards(file, { presets, theme: values.theme });
    const fonts = loadFonts(values.font);
    const root = values.root ?? dirname(resolve(file));
    const plans = cards.flatMap((card) => card.presets.map((preset) => plan(card, preset, fonts, root)));
    return command === "lint" ? lint(plans, values.json === true) : await render(plans, fonts, values.out ?? "cards");
  } catch (error) {
    const system = (error as NodeJS.ErrnoException).code;
    if (!(error instanceof InputError) && system === undefined) throw error;
    console.error((error as Error).message);
    return 2;
  }
}

const parse = (args: string[]) => parseArgs({ args, options: OPTIONS, allowPositionals: true });

function loadFonts(files: string[] | undefined): Fonts {
  try {
    return new Fonts(files);
  } catch (error) {
    throw new InputError((error as Error).message);
  }
}

function print(text: string): number {
  console.log(text);
  return 0;
}

const show = ({ level, at, preset, message }: Plan["problems"][number]) => `${level}: ${at} (${preset}): ${message}`;

function lint(plans: Plan[], json: boolean): number {
  const problems = plans.flatMap((one) => one.problems);
  const errors = problems.filter((problem) => problem.level === "error").length;
  if (json) console.log(JSON.stringify(problems, null, 2));
  else {
    for (const problem of problems) console.log(show(problem));
    console.log(`${plans.length} image(s) checked: ${errors} error(s), ${problems.length - errors} warning(s)`);
  }
  return errors > 0 ? 1 : 0;
}

async function render(plans: Plan[], fonts: Fonts, out: string): Promise<number> {
  let written = 0;
  mkdirSync(out, { recursive: true });
  for (const one of plans) {
    for (const problem of one.problems) console.error(show(problem));
    if (one.problems.some((problem) => problem.level === "error")) continue;
    const image = toPng(await toSvg(one, fonts));
    const path = join(out, `${one.card.name}-${one.preset}.png`);
    // Writing to a new file and renaming it replaces a link at that name instead of writing through it.
    const temporary = join(out, `.${one.card.name}-${one.preset}.${process.pid}.tmp`);
    writeFileSync(temporary, image.asPng(), { flag: "wx" });
    renameSync(temporary, path);
    console.log(`${path}  ${image.width}x${image.height}`);
    written++;
  }
  console.log(`${written} of ${plans.length} image(s) written`);
  return written === plans.length ? 0 : 1;
}

function describe(): string {
  const presets = Object.entries(PRESETS).map(([name, { width, height, use }]) => `  ${name.padEnd(10)} ${`${width}x${height}`.padEnd(10)} ${use}`);
  const layouts = Object.entries(LAYOUTS).map(([name, { required, optional, use }]) => `  ${name.padEnd(10)} ${required.join(", ")}${optional.length ? ` [${optional.join(", ")}]` : ""}  (${use})`);
  return ["Presets", ...presets, "", "Layouts: fields [optional fields]", ...layouts, "", `Themes\n  ${Object.keys(THEMES).join(", ")}`].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
