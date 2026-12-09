// Character import (Foundry side). Reading, validation and mapping are in `import/character-import.mjs`.
import { planCharacter, readCharacter, resolveUpdate } from "./import/character-import.mjs";

const MODULE_ID = "urban-shadows-pbta";

/** Largest accepted import file: a character document is a few KB, this only guards against a wrong file. */
const MAX_IMPORT_BYTES = 1024 * 1024;

const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const notify = (level, key, data) => ui.notifications[level](t(key, data), { console: false });

/** Name + uuid of what the compendiums hold, so the plan can reference documents instead of copying them. */
async function compendiumIndexes() {
  const index = async (name, fields) => {
    const pack = game.packs.get(`${MODULE_ID}.${name}`);
    return pack ? [...(await pack.getIndex({ fields }))] : [];
  };
  const playbooksPack = await index("playbooks", ["type", "system.slug"]);
  return {
    playbooks: playbooksPack
      .filter((entry) => entry.type === "playbook")
      .map((entry) => ({ uuid: entry.uuid, name: entry.name, slug: entry.system?.slug })),
    moves: playbooksPack.filter((entry) => entry.type === "move").map((entry) => ({ uuid: entry.uuid, name: entry.name })),
    equipment: (await index("gear", ["type"]))
      .filter((entry) => entry.type === "equipment")
      .map((entry) => ({ uuid: entry.uuid, name: entry.name })),
  };
}

/** Item data for a plan entry: copied from its compendium document, or created from the document's own data. */
async function itemData(entry) {
  if (entry.data) return entry.data;
  const source = await fromUuid(entry.uuid);
  return source ? game.items.fromCompendium(source) : null;
}

/**
 * Creates the character described by a TOML text. An invalid document creates nothing; every part that
 * cannot be imported is reported in a notification, nothing is corrected silently.
 * @returns {Promise<Actor|null>}
 */
export async function importCharacter(text) {
  const read = await readCharacter(text);
  if (!read.ok) {
    notify("error", "US2E.Import.error.invalid", { errors: read.errors.join(" ; ") });
    return null;
  }
  const plan = planCharacter(read.document, await compendiumIndexes());
  const warnings = [...plan.warnings];

  const actor = await Actor.create({ name: plan.name, type: "character" });
  if (plan.playbook) {
    const source = await fromUuid(plan.playbook.uuid);
    await actor.createEmbeddedDocuments("Item", [source.toObject()], { keepId: true, originalUuid: plan.playbook.uuid });
  }

  // Fields come from the sheet configuration and from the playbook: only write those that exist.
  const { update, warnings: dropped } = resolveUpdate(
    plan,
    plan.relationships ? actor.system.attributes?.[plan.relationships.attribute]?.options : undefined,
    (path) => foundry.utils.hasProperty(actor, path),
  );
  warnings.push(...dropped);
  if (Object.keys(update).length) await actor.update(update);

  const items = (await Promise.all([...plan.moves, ...plan.gear].map(itemData))).filter(Boolean);
  if (items.length) await actor.createEmbeddedDocuments("Item", items);

  if (warnings.length) notify("warn", "US2E.Import.warnings", { name: actor.name, list: warnings.map((w) => t(w.key, w.data)).join(" ; ") });
  else notify("info", "US2E.Import.success", { name: actor.name });
  return actor;
}

/** Opens the import window: a `.toml` file or pasted text, then `importCharacter`. */
export async function openImport() {
  const { DialogV2 } = foundry.applications.api;
  const input = await DialogV2.input({
    window: { title: t("US2E.Import.title") },
    content: `
      <p class="notes">${t("US2E.Import.help")}</p>
      <div class="form-group"><label>${t("US2E.Import.file")}</label><input type="file" name="file" accept=".toml,.txt"></div>
      <div class="form-group stacked"><label>${t("US2E.Import.text")}</label><textarea name="text" rows="12"></textarea></div>`,
    ok: {
      label: t("US2E.Import.submit"),
      callback: async (_event, button) => {
        const file = button.form.elements.file?.files?.[0];
        if (!file) return button.form.elements.text.value;
        if (file.size > MAX_IMPORT_BYTES) {
          ui.notifications.error(t("US2E.Import.error.tooLarge", { max: MAX_IMPORT_BYTES / 1024 }));
          return null;
        }
        return file.text();
      },
    },
  });
  if (!input?.trim()) return null;
  const actor = await importCharacter(input);
  actor?.sheet?.render(true);
  return actor;
}

/** An import button next to « Create Actor » in the Actors directory. */
export function registerImportButton() {
  Hooks.on("renderActorDirectory", (_application, element) => {
    const actions = element.querySelector(".header-actions");
    if (!actions || actions.querySelector("[data-action='us2eImportCharacter']")) return;
    if (!game.user.can("ACTOR_CREATE")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = "us2eImportCharacter";
    button.innerHTML = `<i class="fa-solid fa-file-import" inert></i><span>${t("US2E.Import.button")}</span>`;
    button.addEventListener("click", () => openImport());
    actions.append(button);
  });
}
