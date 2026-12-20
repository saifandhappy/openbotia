import assert from "node:assert/strict";
import { access, glob, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFile(resolve(root, path), "utf8");

test("local links in READMEs have a destination", async () => {
  const paths = [
    "README.md",
    "{apps,packages,tools}/*/README.md",
    "modules/*/*/README.md",
    "deploy/helm/openbotia/README.md",
  ];
  const missing = [];
  for await (const file of glob(paths, { cwd: root })) {
    const markdown = await read(file);
    for (const [, link] of markdown.matchAll(/\[[^\]]*\]\((?![a-z]+:|#)([^)#]+)(?:#[^)]*)?\)/giu)) {
      try {
        await access(resolve(root, dirname(file), decodeURIComponent(link)));
      } catch {
        missing.push(`${file} → ${link}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("the root TypeScript build reaches every application, module and shared package", async () => {
  const projects = new Set();
  async function visit(directory) {
    if (projects.has(directory)) return;
    projects.add(directory);
    const config = JSON.parse(await read(resolve(directory, "tsconfig.json")));
    for (const reference of config.references ?? []) {
      await visit(resolve(directory, reference.path));
    }
  }
  await visit(root);
  const configs = ["{apps,packages}/*/tsconfig.json", "modules/*/*/tsconfig.json"];
  for await (const file of glob(configs, { cwd: root })) {
    assert.ok(projects.has(resolve(root, dirname(file))), `Missing project reference for ${file}`);
  }
});
