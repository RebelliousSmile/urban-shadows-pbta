import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  gearTags, normalize, planCharacter, readCharacter, resolveUpdate, selectRelationships, toList, toParagraphs,
} from "../module/import/character-import.mjs";

const SAMPLE = readFileSync(new URL("./fixtures/the-aware.toml", import.meta.url), "utf8");
const compendium = {
  playbooks: [{ uuid: "Compendium.x.playbooks.Item.A", name: "The AWARE", slug: "the-aware" }],
  moves: [{ uuid: "Compendium.x.playbooks.Item.M", name: "I Know a Guy" }],
  equipment: [{ uuid: "Compendium.x.gear.Item.G", name: "9mm Beretta" }],
};

test("a valid document is read", async () => {
  const result = await readCharacter(SAMPLE);
  assert.equal(result.ok, true);
  assert.equal(result.document.slug, "the-aware");
});

test("a document that the schema refuses is not corrected", async () => {
  const result = await readCharacter('slug = "x"');
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.startsWith("name:")));
});

test("TOML syntax errors are reported, not thrown", async () => {
  const result = await readCharacter("slug = ");
  assert.equal(result.ok, false);
  assert.ok(result.errors.length > 0);
});

test("another game is refused", async () => {
  const result = await readCharacter(SAMPLE.replace('game = "urban-shadows"', 'game = "monsterhearts"'));
  assert.equal(result.ok, false);
});

test("the plan carries name, playbook, stats, details and attributes", async () => {
  const { document } = await readCharacter(SAMPLE);
  const plan = planCharacter(document, compendium);
  assert.equal(plan.name, "Alex (they/them)");
  assert.equal(plan.playbook.uuid, "Compendium.x.playbooks.Item.A");
  assert.equal(plan.update["system.stats.mind.value"], -1);
  assert.equal(plan.update["system.stats.wild.value"], -1);
  assert.equal(plan.update["system.details.demeanor.value"], "<p>Watchful</p>");
  assert.equal(plan.update["system.attributes.corruption.value"], 0);
  assert.match(plan.update["system.attributes.debts.value"], /^<ul><li><p>Someone covered/);
  assert.deepEqual(plan.relationships, {
    attribute: "TheAware",
    labels: ["Younger sibling", "Loyal significant other", "Struggling best friend"],
  });
});

test("compendium moves and gear are referenced, the rest is created", async () => {
  const { document } = await readCharacter(SAMPLE);
  const plan = planCharacter(document, compendium);
  assert.deepEqual(plan.moves, [{ uuid: "Compendium.x.playbooks.Item.M" }]);
  assert.equal(plan.gear.length, 4);
  assert.deepEqual(plan.gear[3], { uuid: "Compendium.x.gear.Item.G" });
  assert.equal(plan.gear[0].data.name, "A small apartment");
});

test("a move absent from the compendium is created and reported", async () => {
  const { document } = await readCharacter(SAMPLE);
  const plan = planCharacter(document, { ...compendium, moves: [] });
  assert.equal(plan.moves[0].data.name, "I Know a Guy");
  assert.equal(plan.moves[0].data.system.moveType, "playbook");
  assert.ok(plan.warnings.some((w) => w.key === "US2E.Import.warning.moveCreated"));
});

test("a move marked as not acquired is skipped", async () => {
  const { document } = await readCharacter(SAMPLE.replace('moveType = "playbook"', 'moveType = "playbook"\nchecked = false'));
  assert.deepEqual(planCharacter(document, compendium).moves, []);
});

test("a missing playbook is reported and the rest is still planned", async () => {
  const { document } = await readCharacter(SAMPLE);
  const plan = planCharacter(document, { ...compendium, playbooks: [] });
  assert.equal(plan.playbook, null);
  assert.ok(plan.warnings.some((w) => w.key === "US2E.Import.warning.playbookMissing"));
  assert.equal(plan.update["system.stats.blood.value"], 0);
});

test("sections that are not character state are reported as not imported", async () => {
  const { document } = await readCharacter(SAMPLE);
  const warning = planCharacter(document, compendium).warnings.find((w) => w.key === "US2E.Import.warning.ignored");
  assert.ok(warning);
  for (const section of ["harm", "statuses", "editorial", "creation"]) assert.ok(warning.data.sections.includes(section));
});

test("mortal relationships are matched by the short label inside the printed sentence", () => {
  const options = {
    0: { label: "A younger sibling who relies on you for transportation and advice", value: false },
    1: { label: "A loyal significant other who expects you home by midnight", value: false },
    2: { label: "A struggling best friend who always gets into messy altercations", value: false },
    3: { label: "A boss who underpays you", value: false },
  };
  const { update, unmatched } = selectRelationships("TheAware", options, ["Younger sibling", "Struggling best friend", "Rival"]);
  assert.deepEqual(update, {
    "system.attributes.TheAware.options.0.value": true,
    "system.attributes.TheAware.options.2.value": true,
  });
  assert.deepEqual(unmatched, ["Rival"]);
});

test("gear tags follow the booklet notation", () => {
  assert.deepEqual(gearTags({ name: "x", harm: 2, range: ["near"], tags: ["loud"] }), ["2-harm", "near", "loud"]);
  assert.deepEqual(gearTags({ name: "x", harm: "stun" }), ["s-harm"]);
  assert.deepEqual(gearTags({ name: "x", armor: { value: 1, mode: "base" } }), ["1-armor"]);
  assert.deepEqual(gearTags({ name: "x", armor: { value: 1, mode: "bonus" } }), ["armor+1"]);
});

test("text helpers escape HTML and compare without accents or case", () => {
  assert.equal(toParagraphs("a <b>\n\nc"), "<p>a &lt;b&gt;</p><p>c</p>");
  assert.equal(toList(["x & y"]), "<ul><li><p>x &amp; y</p></li></ul>");
  assert.equal(normalize("Évolution  d'Âme!"), "evolution d ame");
});

test("resolveUpdate keeps the paths the actor has and warns about the others", () => {
  const plan = { update: { "system.stats.blood.value": 1, "system.details.lookOne.value": "<p>x</p>" }, relationships: null };
  const { update, warnings } = resolveUpdate(plan, undefined, (path) => path.startsWith("system.stats."));
  assert.deepEqual(update, { "system.stats.blood.value": 1 });
  assert.deepEqual(warnings, [{ key: "US2E.Import.warning.field", data: { path: "system.details.lookOne.value" } }]);
});

test("resolveUpdate ticks matched relationships and reports the others, without touching the plan", () => {
  const options = { 0: { label: "A younger sibling who relies on you", value: false } };
  const plan = { update: {}, relationships: { attribute: "TheAware", labels: ["Younger sibling", "Rival"] } };
  const { update, warnings } = resolveUpdate(plan, options, () => true);
  assert.deepEqual(update, { "system.attributes.TheAware.options.0.value": true });
  assert.deepEqual(warnings, [{ key: "US2E.Import.warning.relationship", data: { label: "Rival" } }]);
  assert.deepEqual(plan.update, {});
});

test("resolveUpdate drops the ticks of a relationship attribute the actor does not have", () => {
  const plan = { update: {}, relationships: { attribute: "TheAware", labels: ["Younger sibling"] } };
  const { update, warnings } = resolveUpdate(plan, undefined, () => true);
  assert.deepEqual(update, {});
  assert.deepEqual(warnings, [{ key: "US2E.Import.warning.relationship", data: { label: "Younger sibling" } }]);
});
