import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCommand } from "./process.ts";

test("a missing working folder is not reported as a missing program", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "lab-backend-process-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const missing = path.join(root, "missing");

  await assert.rejects(runCommand("sh", ["-c", "true"], { cwd: missing }), (error: Error) => {
    assert.doesNotMatch(error.message, /was not found/);
    assert.match(error.message, new RegExp(`${missing.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} does not exist`));
    return true;
  });
});

test("a missing program is still reported as not found", async () => {
  await assert.rejects(runCommand("definitely-not-a-containerlab-binary", [], { cwd: os.tmpdir() }), {
    message: /definitely-not-a-containerlab-binary was not found/
  });
});
