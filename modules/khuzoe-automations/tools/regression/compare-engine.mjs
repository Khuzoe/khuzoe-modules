import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync, mkdirSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const script = fileURLToPath(new URL("./prove.mjs", import.meta.url));
const temporary = !process.env.KHUZOE_REPORT_DIR;
const root = temporary ? mkdtempSync(join(tmpdir(), "khuzoe-engine-")) : resolve(process.env.KHUZOE_REPORT_DIR);
function run(legacy) {
  const dir = legacy ? join(root, "legacy") : root;
  mkdirSync(dir, {recursive: true});
  const result = spawnSync(process.execPath, [script, ...(legacy ? ["--legacy"] : [])], {
    windowsHide: true, encoding: "utf8", timeout: 90000,
    env: {...process.env, KHUZOE_REPORT_DIR: dir}
  });
  if (result.status !== 0) throw result.error ?? Error(result.stdout + result.stderr);
  console.log(legacy ? "Precedente" : "Motore", result.stdout.trim().split("\n").at(-1));
  return name => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
}

try {
  const engine = run(false);
  const legacy = run(true);
  for (const name of ["catalogo", "tracce", "prove"]) assert.deepEqual(engine(name), legacy(name), "Esiti diversi in " + name);
  const status = engine("motore");
  assert.equal(status.length, 15);
  assert.ok(status.every(item => item.executions && !item.legacy));
  assert.ok(legacy("motore").every(item => !item.executions && item.legacy));
  console.log("Confronto OK ·", status.length, "automazioni,",
    engine("prove").tests.reduce((n, test) => n + test.results.length, 0), "confronti e",
    engine("tracce").length, "tracce identiche");
} finally {
  if (temporary) rmSync(root, {force: true, recursive: true});
}
