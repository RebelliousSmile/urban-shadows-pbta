/**
 * Repository consistency checks (run by `npm run check` and by CI).
 *
 *  1. Every string `playbook: "<slug>"` in module/helpers/pbta-config.mjs
 *     must match the slug of a playbook in src/packs/playbooks/.
 *  2. lang/pt-br.json and lang/fr.json must match lang/en.json: exactly the same keys.
 *  3. Every JSON file under src/packs/ must parse.
 *  4. Every "US2E.Import.*" key written in the import code must exist in lang/en.json.
 *
 * Exit code 1 when any check fails.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const errors = [];

function flatten(obj, prefix = "") {
  return Object.entries(obj).flatMap(([key, value]) =>
    value && typeof value === "object"
      ? flatten(value, `${prefix}${key}.`)
      : [`${prefix}${key}`]
  );
}

// 3. Pack JSON validity (also collects playbook slugs for check 1)
const packsRoot = "src/packs";
const slugs = new Set();
for (const pack of readdirSync(packsRoot, { withFileTypes: true })) {
  if (!pack.isDirectory()) continue;
  for (const file of readdirSync(join(packsRoot, pack.name))) {
    if (!file.endsWith(".json")) continue;
    const path = join(packsRoot, pack.name, file);
    try {
      const doc = JSON.parse(readFileSync(path, "utf8"));
      if (pack.name === "playbooks" && doc.type === "playbook" && doc.system?.slug) {
        slugs.add(doc.system.slug);
      }
    } catch (e) {
      errors.push(`${path}: invalid JSON (${e.message})`);
    }
  }
}

// 1. Playbook slugs referenced by the sheet configuration
const config = readFileSync("module/helpers/pbta-config.mjs", "utf8");
const used = new Set([...config.matchAll(/playbook:\s*"([^"]+)"/g)].map((m) => m[1]));
for (const slug of used) {
  if (!slugs.has(slug)) {
    errors.push(`pbta-config.mjs references playbook "${slug}" which has no pack in src/packs/playbooks/ (known: ${[...slugs].join(", ")})`);
  }
}
if (slugs.size === 0) errors.push("no playbook slug found in src/packs/playbooks/");

// 2. Language parity
const en = new Set(flatten(JSON.parse(readFileSync("lang/en.json", "utf8"))));
for (const file of ["lang/pt-br.json", "lang/fr.json"]) {
  const other = new Set(flatten(JSON.parse(readFileSync(file, "utf8"))));
  for (const key of en) if (!other.has(key)) errors.push(`${file} is missing key "${key}"`);
  for (const key of other) if (!en.has(key)) errors.push(`lang/en.json is missing key "${key}" (present in ${file})`);
}

// 4. Keys used by the character import (written as literals, so a typo would only show up in game)
for (const file of ["module/import/character-import.mjs", "module/import-export.mjs"]) {
  for (const [, key] of readFileSync(file, "utf8").matchAll(/"(US2E\.Import\.[\w.]+)"/g)) {
    if (!en.has(key)) errors.push(`${file} uses "${key}", which is missing from lang/en.json`);
  }
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${used.size} playbook slugs, ${en.size} lang keys, pack JSON valid`);
