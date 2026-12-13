// Every skill follows the Agent Skills format, and its links work.
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const skills = globSync("skills/*/SKILL.md", { cwd: root });

test("there is a skill", () => assert.ok(skills.length > 0));

for (const file of skills) {
  test(`${file}: frontmatter and size`, () => {
    const text = readFileSync(join(root, file), "utf8");
    const match = /^---\nname: (.+)\ndescription: (.+)\n(?:[a-z-]+: .+\n)*---\n/.exec(text);
    assert.ok(match, "SKILL.md must start with name and description");
    const [, name = "", description = ""] = match;
    assert.equal(name, basename(dirname(file)));
    assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(name.length <= 64);
    assert.ok(description.length >= 40 && description.length <= 1024);
    assert.ok(text.split("\n").length <= 250);
  });
}

for (const file of [...globSync("skills/**/*.md", { cwd: root }), "README.md"]) {
  test(`${file}: relative links exist`, () => {
    const prose = readFileSync(join(root, file), "utf8").replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
    for (const [, target = ""] of prose.matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g)) {
      assert.ok(existsSync(join(root, dirname(file), target)), `${target} does not exist`);
    }
  });
}
