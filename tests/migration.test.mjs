import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASSET_PATH_MAPPINGS,
  needsPathUpdate,
  updateAssetPath,
} from "../module/helpers/migration.mjs";

const PREFIX = "modules/urban-shadows-pbta/";

// updateAssetPath logs each rewrite; keep the test output clean.
const log = console.log;
test.before(() => { console.log = () => {}; });
test.after(() => { console.log = log; });

test("every mapping rewrites a path that uses it, with and without module prefix", () => {
  for (const [oldPath, newPath] of Object.entries(ASSET_PATH_MAPPINGS)) {
    const sample = oldPath.endsWith("/") ? `${oldPath}sword.svg` : oldPath;
    const expected = oldPath.endsWith("/") ? `${newPath}sword.svg` : newPath;
    assert.equal(needsPathUpdate(sample), true, sample);
    assert.equal(updateAssetPath(sample), expected, sample);
    assert.equal(needsPathUpdate(PREFIX + sample), true, PREFIX + sample);
    assert.equal(updateAssetPath(PREFIX + sample), PREFIX + expected, PREFIX + sample);
  }
});

test("migration is idempotent: an updated path needs no further update", () => {
  for (const [oldPath, newPath] of Object.entries(ASSET_PATH_MAPPINGS)) {
    const sample = oldPath.endsWith("/") ? `${oldPath}sword.svg` : oldPath;
    const once = updateAssetPath(sample);
    assert.equal(needsPathUpdate(once), false, once);
    assert.equal(updateAssetPath(once), once);
  }
});

test("paths unrelated to the module are left unchanged", () => {
  for (const path of [
    "icons/svg/mystery-man.svg",
    "worlds/my-world/token.png",
    "modules/other-module/assets/cover.webp.png",
    "assets/original/cover.webp",
  ]) {
    assert.equal(needsPathUpdate(path), false, path);
    assert.equal(updateAssetPath(path), path, path);
  }
});

test("empty and non-string values are tolerated", () => {
  for (const value of [undefined, null, "", 0, {}, []]) {
    assert.equal(needsPathUpdate(value), false);
    assert.equal(updateAssetPath(value), value);
  }
});
