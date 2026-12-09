// Construit `module/vendor/schema-pbta.mjs` : le codec TOML des livrets Urban Shadows (schema-pbta, Zod 4 et smol-toml)
// en un seul module ESM, parce que Foundry ne résout pas les imports nus.
// Le fichier produit est commité : relancer `npm run build:vendor` après un changement de version de schema-pbta.
import { build } from "esbuild";
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const sortie = join(racine, "module", "vendor", "schema-pbta.mjs");

await build({
  entryPoints: [join(racine, "tools", "codecs-entry.mjs")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  minify: true,
  legalComments: "none",
  outfile: sortie,
  logLevel: "warning",
});

console.log(`codec bundlé : ${((await stat(sortie)).size / 1024).toFixed(0)} Ko -> ${sortie}`);
