// Character import from a schema-pbta `urban-shadows-playbook` TOML document.
// Pure module: no Foundry global is used here, so it runs (and is tested) under Node.
// The Foundry side lives in `../import-export.mjs`.
// The schema-pbta codec (a large bundle) is loaded on first use, not at startup.

export const GAME = "urban-shadows";
export const STAT_KEYS = Object.freeze(["blood", "heart", "mind", "spirit", "mortalis", "night", "power", "wild"]);
export const MOVE_TYPES = Object.freeze(["basic", "playbook", "debt", "circle", "city", "hub", "corruption", "spells"]);
/** Playbook slug -> key of the actor attribute that lists its mortal relationships. */
export const RELATIONSHIP_ATTRIBUTES = Object.freeze({ "the-aware": "TheAware" });
/** Document sections that describe the playbook or the printed sheet, not the character: never imported. */
export const NOT_IMPORTED = Object.freeze([
  "statuses", "markedCircles", "advancementCircles", "advancement", "laterAdvancement", "harm", "scars",
  "corruption", "creation", "editorial", "extras", "intimacy", "endMove", "statsDetail", "description",
  "mortalRelationships", "statProfiles", "choiceSets", "playbookImage", "actorType",
]);

const MAX_CORRUPTION = 5;

/** Lowercase, accent-free, punctuation-free form used to compare names and labels. */
export const normalize = (text) =>
  String(text).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const escapeHtml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain text -> HTML paragraphs (blank line = new paragraph). */
export const toParagraphs = (text) =>
  String(text).trim().split(/\r?\n\s*\r?\n/).map((p) => `<p>${escapeHtml(p.trim()).replace(/\r?\n/g, "<br>")}</p>`).join("");

/** List of lines -> HTML list. */
export const toList = (lines) => `<ul>${lines.map((l) => `<li><p>${escapeHtml(l)}</p></li>`).join("")}</ul>`;

function issueMessages(error) {
  if (Array.isArray(error?.issues)) return error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  return [String(error?.message ?? error)];
}

/**
 * Reads and validates a TOML text with the schema-pbta codec. Nothing is corrected: an invalid document is refused.
 * @returns {Promise<{ok: true, document: object} | {ok: false, errors: string[]}>}
 */
export async function readCharacter(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  let document;
  try {
    const { parseUrbanShadowsPlaybookToml } = await import("../vendor/schema-pbta.mjs");
    document = parseUrbanShadowsPlaybookToml(source);
  } catch (error) {
    return { ok: false, errors: issueMessages(error) };
  }
  if (document.game !== GAME) return { ok: false, errors: [`game: expected "${GAME}", got "${document.game}"`] };
  return { ok: true, document };
}

/** Tags of a piece of gear written as the booklet prints it (`2-harm`, `1-armor`, `armor+1`, ranges, tags). */
export function gearTags(item) {
  const tags = [];
  if (item.harm === "stun") tags.push("s-harm");
  else if (item.harm !== undefined) tags.push(`${item.harm}-harm`);
  if (item.armor) tags.push(item.armor.mode === "bonus" ? `armor+${item.armor.value}` : `${item.armor.value}-armor`);
  tags.push(...(item.range ?? []), ...(item.tags ?? []));
  return tags;
}

const byName = (index) => new Map(index.map((entry) => [normalize(entry.name), entry]));

function planMoves(document, moves, warnings) {
  const known = byName(moves);
  const plan = [];
  for (const entry of document.moves ?? []) {
    if (entry.checked === false) continue;
    if (!("name" in entry)) {
      warnings.push({ key: "US2E.Import.warning.moveReference", data: { ref: entry.ref } });
      continue;
    }
    const match = known.get(normalize(entry.name));
    if (match) {
      plan.push({ uuid: match.uuid });
      continue;
    }
    let moveType = entry.moveType;
    if (!MOVE_TYPES.includes(moveType)) {
      warnings.push({ key: "US2E.Import.warning.moveType", data: { name: entry.name, moveType } });
      moveType = "playbook";
    }
    warnings.push({ key: "US2E.Import.warning.moveCreated", data: { name: entry.name } });
    plan.push({ data: { name: entry.name, type: "move", system: { description: toParagraphs(entry.description), moveType } } });
  }
  return plan;
}

function planGear(document, equipment) {
  const known = byName(equipment);
  return (document.gear ?? []).map((item) => {
    const match = known.get(normalize(item.name));
    if (match) return { uuid: match.uuid };
    const tags = gearTags(item).map((value) => ({ value }));
    return {
      data: {
        name: item.name,
        type: "equipment",
        system: {
          description: item.description ? toParagraphs(item.description) : "",
          equipmentType: "gear",
          quantity: 1,
          tags: JSON.stringify(tags),
        },
      },
    };
  });
}

/**
 * Turns a validated document into what has to be created, without touching Foundry.
 * @param {object} document result of `readCharacter`
 * @param {{playbooks: {uuid: string, name: string, slug: string}[], moves: {uuid: string, name: string}[], equipment: {uuid: string, name: string}[]}} compendium indexes
 * @returns {{name: string, playbook: ({uuid: string, name: string}|null), update: Record<string, unknown>,
 *   relationships: ({attribute: string, labels: string[]}|null), moves: object[], gear: object[], warnings: {key: string, data: object}[]}}
 */
export function planCharacter(document, { playbooks = [], moves = [], equipment = [] } = {}) {
  const warnings = [];
  const update = {};

  const playbook = playbooks.find((p) => p.slug === document.slug) ?? null;
  if (!playbook) warnings.push({ key: "US2E.Import.warning.playbookMissing", data: { slug: document.slug } });

  for (const [key, value] of Object.entries(document.stats ?? {})) {
    if (STAT_KEYS.includes(key)) update[`system.stats.${key}.value`] = value;
    else warnings.push({ key: "US2E.Import.warning.stat", data: { stat: key } });
  }

  if (document.look) update["system.details.lookOne.value"] = toParagraphs(document.look);
  if (document.demeanor) update["system.details.demeanor.value"] = toParagraphs(document.demeanor);
  if (document.sessionNotes) update["system.details.notes.value"] = toParagraphs(document.sessionNotes);
  if (document.letItOut?.length) update["system.attributes.letItOut.value"] = toList(document.letItOut);
  if (document.debts?.length) update["system.attributes.debts.value"] = toList(document.debts);

  let relationships = null;
  for (const [key, value] of Object.entries(document.attributes ?? {})) {
    if (key === "corruption") {
      if (Number.isInteger(value) && value >= 0 && value <= MAX_CORRUPTION) update["system.attributes.corruption.value"] = value;
      else warnings.push({ key: "US2E.Import.warning.corruption", data: { value: String(value) } });
    } else if (key === "mortalRelationships") {
      const attribute = RELATIONSHIP_ATTRIBUTES[document.slug];
      if (!attribute) {
        warnings.push({ key: "US2E.Import.warning.relationships", data: { slug: document.slug } });
        continue;
      }
      const catalogue = new Map((document.mortalRelationships ?? []).map((r) => [r.key, r.label]));
      relationships = { attribute, labels: value.map((k) => catalogue.get(k) ?? k) };
    } else {
      warnings.push({ key: "US2E.Import.warning.attribute", data: { attribute: key } });
    }
  }

  const ignored = NOT_IMPORTED.filter((section) => document[section] !== undefined);
  if (ignored.length) warnings.push({ key: "US2E.Import.warning.ignored", data: { sections: ignored.join(", ") } });

  return {
    name: document.characterName ?? document.name,
    playbook: playbook && { uuid: playbook.uuid, name: playbook.name },
    update,
    relationships,
    moves: planMoves(document, moves, warnings),
    gear: planGear(document, equipment),
    warnings,
  };
}

/**
 * Ticks the options of a ListMany attribute whose label contains one of the wanted labels.
 * The playbook prints longer sentences than the document's short labels, hence "contains".
 * @param {Record<string, {label: string}>} options `actor.system.attributes[attribute].options`
 * @returns {{update: Record<string, boolean>, unmatched: string[]}}
 */
export function selectRelationships(attribute, options, labels) {
  const update = {};
  const unmatched = [];
  for (const label of labels) {
    const wanted = normalize(label);
    const found = Object.entries(options ?? {}).find(([, option]) => normalize(option.label).includes(wanted));
    if (found) update[`system.attributes.${attribute}.options.${found[0]}.value`] = true;
    else unmatched.push(label);
  }
  return { update, unmatched };
}

/**
 * What can be written on a freshly created actor: the plan's update plus the ticked relationships, restricted to
 * the paths the actor really has (the sheet configuration and the playbook decide). Nothing is written silently
 * wrong: every dropped path or unmatched relationship becomes a warning.
 * @param {{update: Record<string, unknown>, relationships: ({attribute: string, labels: string[]}|null)}} plan
 * @param {Record<string, {label: string}>|undefined} relationshipOptions options of the actor's relationship attribute
 * @param {(path: string) => boolean} hasPath whether the actor has this data path
 * @returns {{update: Record<string, unknown>, warnings: {key: string, data: object}[]}}
 */
export function resolveUpdate(plan, relationshipOptions, hasPath) {
  const update = { ...plan.update };
  const warnings = [];
  if (plan.relationships) {
    const { update: ticks, unmatched } = selectRelationships(plan.relationships.attribute, relationshipOptions, plan.relationships.labels);
    Object.assign(update, ticks);
    for (const label of unmatched) warnings.push({ key: "US2E.Import.warning.relationship", data: { label } });
  }
  for (const path of Object.keys(update)) {
    if (hasPath(path)) continue;
    delete update[path];
    warnings.push({ key: "US2E.Import.warning.field", data: { path } });
  }
  return { update, warnings };
}
