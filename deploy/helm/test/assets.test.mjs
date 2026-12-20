import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const chart = resolve(here, "../openbotia");

test("ships the expected chart and operational assets", async () => {
  const expected = [
    "Chart.yaml",
    "values.yaml",
    "values.schema.json",
    "templates/bot-deployment.yaml",
    "templates/bot-statefulset.yaml",
    "templates/jobs-deployment.yaml",
    "templates/migration-job.yaml",
    "templates/post-upgrade-verify.yaml",
    "examples/cluster-values.yaml",
    "examples/read-replica-values.yaml",
  ];
  const files = await walk(chart);
  for (const path of expected) {
    assert.ok(files.includes(path.replaceAll("/", sep)), `missing ${path}`);
  }
});

test("chart values contain no runtime secrets", async () => {
  const values = await readFile(join(chart, "values.yaml"), "utf8");
  const examples = [
    await readFile(join(chart, "examples", "cluster-values.yaml"), "utf8"),
    await readFile(join(chart, "examples", "read-replica-values.yaml"), "utf8"),
  ].join("\n");
  for (const field of ["discordToken", "databaseUrl", "readReplicaUrl", "redisUrl"]) {
    const match = values.match(new RegExp(`^  ${field}: (.*)$`, "mu"));
    assert.equal(match?.[1].trim(), '""', `${field} must default to an empty value`);
  }
  assert.doesNotMatch(examples, /(?:postgres(?:ql)?:\/\/|Bearer\s+\S+|DISCORD_TOKEN\s*:)/iu);
  assert.doesNotMatch(examples, /password\s*:\s*(?!["']?["']?$).+/iu);
});

test("templates include migration, staged rollout and readiness gates", async () => {
  const migration = await readFile(join(chart, "templates", "migration-job.yaml"), "utf8");
  const statefulset = await readFile(join(chart, "templates", "bot-statefulset.yaml"), "utf8");
  const service = await readFile(join(chart, "templates", "bot-service.yaml"), "utf8");

  assert.match(migration, /pre-upgrade/u);
  assert.match(migration, /post-install/u);
  assert.match(migration, /OPENBOTIA|DATABASE_URL|envFrom/u);
  assert.match(statefulset, /updateStrategy:[\s\S]*partition/u);
  assert.match(statefulset, /maxUnavailable|podManagementPolicy: Parallel/u);
  assert.match(statefulset, /readinessProbe/u);
  assert.match(service, /clusterIP: None/u);
});

test("Helm directives are balanced in every template", async () => {
  const templateDirectory = join(chart, "templates");
  for (const path of await walk(templateDirectory)) {
    const absolute = join(templateDirectory, path);
    if (!absolute.endsWith(".yaml") && !absolute.endsWith(".tpl") && !absolute.endsWith(".txt")) {
      continue;
    }
    const text = await readFile(absolute, "utf8");
    const directives = [...text.matchAll(/\{\{-?\s*([a-zA-Z]+)/gu)].map((match) => match[1]);
    const opens = directives.filter((directive) =>
      ["if", "with", "range", "define"].includes(directive),
    ).length;
    const closes = directives.filter((directive) => directive === "end").length;
    assert.equal(closes, opens, `${relative(chart, absolute)} has unbalanced directives`);
  }
});

test("helm lint and render pass when Helm is installed", async (context) => {
  const version = spawnSync("helm", ["version", "--short"], {
    encoding: "utf8",
  });
  if (version.error?.code === "ENOENT" || version.status !== 0) {
    context.skip("Helm is not installed.");
    return;
  }

  const lint = spawnSync("helm", ["lint", chart], { encoding: "utf8" });
  assert.equal(lint.status, 0, lint.stderr || lint.stdout);

  for (const values of [
    null,
    join(chart, "examples", "cluster-values.yaml"),
    join(chart, "examples", "read-replica-values.yaml"),
  ]) {
    const arguments_ = ["template", "openbotia", chart];
    if (values) {
      arguments_.push("--values", values);
    } else {
      arguments_.push("--set", "secrets.existingSecret=runtime");
    }
    const rendered = spawnSync("helm", arguments_, { encoding: "utf8" });
    assert.equal(rendered.status, 0, rendered.stderr || rendered.stdout);
    assert.match(rendered.stdout, /kind: (?:Deployment|StatefulSet)/u);
  }
});

async function walk(directory, prefix = "") {
  const paths = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const next = prefix ? join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      paths.push(...(await walk(join(directory, entry.name), next)));
    } else {
      paths.push(next);
    }
  }
  return paths;
}
