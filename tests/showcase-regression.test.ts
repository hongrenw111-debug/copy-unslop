import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { compareCopy } from "../src/index.js";

test("All trilingual showcase fixtures improve cleanly from unshippable Before to clean After", () => {
  const examplesDir = path.resolve("examples");
  const cases = fs
    .readdirSync(examplesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "rendered")
    .map((d) => d.name)
    .sort();

  assert.ok(cases.length >= 4, "Expected at least 4 showcase fixtures");

  for (const slug of cases) {
    const dir = path.join(examplesDir, slug);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
    const before = fs.readFileSync(path.join(dir, "before.md"), "utf8");
    const after = fs.readFileSync(path.join(dir, "after.md"), "utf8");
    const facts = fs
      .readFileSync(path.join(dir, "facts.txt"), "utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const diff = compareCopy(
      { text: before, locale: meta.locale, channel: meta.channel, facts },
      { text: after },
      meta.title
    );

    assert.equal(diff.before.scores.shippable, false, `${slug}: before should not be shippable`);
    assert.ok(diff.before.counts.block >= 5, `${slug}: before should have >= 5 blocks, got ${diff.before.counts.block}`);
    assert.equal(diff.after.counts.block, 0, `${slug}: after has residual blocks: ${JSON.stringify(diff.after.findings)}`);
    assert.equal(diff.after.scores.shippable, true, `${slug}: after should be shippable`);
    assert.equal(diff.delta.introducedCount, 0, `${slug}: after introduced new issues`);
    assert.ok(diff.delta.overallDelta >= 70, `${slug}: expected >= +70 overall gain`);
  }
});
