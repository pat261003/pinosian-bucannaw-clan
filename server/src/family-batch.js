import { z } from "zod";
import {
  addParents,
  createPerson,
  fail,
  fullName,
  graph,
  idSchema,
  personSchema,
} from "./model.js";

const typedName = z.string().trim().min(1).max(333);
const hasName = (person) =>
  !!(
    person.first_name ||
    person.middle_name ||
    person.last_name ||
    person.suffix
  );
const draft = personSchema
  .pick({ first_name: true, middle_name: true, last_name: true, suffix: true })
  .refine(hasName, "Enter a name.");
const existingMember = z.object({
  action: z.literal("existing"),
  id: idSchema,
});
const member = z.discriminatedUnion("action", [
  existingMember,
  z.object({
    action: z.literal("new"),
    person: draft,
    confirmed_distinct: z.boolean().default(false),
  }),
]);
const updateName = z.object({
  action: z.literal("update_name"),
  id: idSchema,
  person: draft,
  expected_name: draft,
});
const batchSchema = z.object({
  parents: z.array(member).min(1).max(2),
  children: z
    .array(
      z.discriminatedUnion("action", [
        existingMember,
        updateName,
        z.object({
          action: z.literal("new"),
          person: personSchema
            .extend({ gender: personSchema.shape.gender.default("Unknown") })
            .refine(hasName, "Enter a name."),
          confirmed_distinct: z.boolean().default(false),
        }),
      ]),
    )
    .min(1)
    .max(30),
});
const canonical = (text) =>
  text.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
const display = (person) => ({
  id: person.id,
  full_name: person.full_name,
  birth_date: person.birth_date,
  gender: person.gender,
  life_status: person.life_status,
  is_clan_founder: person.is_clan_founder,
  visible_clan_ids: person.visible_clan_ids,
});
const nameFields = ({ first_name, middle_name, last_name, suffix }) => ({
  first_name,
  middle_name,
  last_name,
  suffix,
});

export async function findBatchMatches(db, body) {
  const { names } = z.object({ names: z.array(typedName).max(32) }).parse(body);
  const g = await graph(db);
  const byName = new Map();
  for (const person of g.people) {
    const key = canonical(person.full_name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(person);
  }
  return names.map((text) =>
    (byName.get(canonical(text)) || []).map((person) => ({
      ...display(person),
      name_fields: nameFields(person),
      parents: g.links
        .filter((link) => link.child_id === person.id)
        .map((link) => g.byId.get(link.parent_id).full_name),
      parent_ids: g.links
        .filter((link) => link.child_id === person.id)
        .map((link) => link.parent_id),
      clans: person.visible_clan_ids.map((id) => g.byId.get(id).full_name),
    })),
  );
}

export async function saveFamilyBatch(db, body) {
  const batch = batchSchema.parse(body);
  const g = await graph(db);
  const existing = (row) => g.byId.get(row.id);
  const known = batch.parents
    .filter((row) => row.action === "existing")
    .map(existing);
  if (!known.length || known.some((person) => !person))
    fail("Choose an existing parent who is connected to a clan.");
  if (!known.some((person) => person.visible_clan_ids.length))
    fail("Add one parent under their own family first.");
  if (known.some((person) => person.is_clan_head))
    fail("Choose one of the six clans or a later generation.");
  if (
    known.some((person) => person.is_clan_founder) &&
    batch.parents.length > 1
  )
    fail(
      "Only the clan founder is recorded as a parent in this generation.",
      409,
    );
  if (new Set(known.map((person) => person.id)).size !== known.length)
    fail("Choose two different parents.");
  const selectedChildren = new Set();
  const names = new Set(g.people.map((person) => canonical(person.full_name)));

  async function resolve(row, label) {
    if (row.action === "existing") {
      const person = existing(row);
      if (!person) fail(label + ": this person no longer exists.", 409);
      return person;
    }
    const key = canonical(fullName(row.person));
    if (names.has(key) && !row.confirmed_distinct)
      fail(
        label +
          ": this name is already in the tree or in this batch. Check matches before saving.",
        409,
      );
    const created = await createPerson(db, {
      gender: "Unknown",
      life_status: "Unknown",
      ...row.person,
      // The batch has already compared complete names, including suffixes.
      allow_duplicate: true,
    });
    names.add(key);
    return { ...created, full_name: fullName(created) };
  }

  const parents = [];
  for (const [index, row] of batch.parents.entries())
    parents.push(await resolve(row, "Parent " + (index + 1)));
  const parentIds = parents.map((person) => person.id);
  const anchor = known.find((person) => person.visible_clan_ids.length);
  const counts = { added: 0, linked: 0, updated: 0, already: 0 };
  const children = [];
  const parentLinks = new Map();
  for (const { child_id, parent_id } of g.links) {
    if (!parentLinks.has(child_id)) parentLinks.set(child_id, []);
    parentLinks.get(child_id).push(parent_id);
  }
  const belongsToFamily = (ids) =>
    ids.length === parentIds.length &&
    ids.every((id) => parentIds.includes(id));
  const familyNames = new Map(
    g.people
      .filter((p) => belongsToFamily(parentLinks.get(p.id) || []))
      .map((p) => [p.id, canonical(p.full_name)]),
  );
  function rejectSiblingDuplicate(person, label, id) {
    const key = canonical(fullName(person));
    if (
      [...familyNames].some(([sibling, name]) => sibling !== id && name === key)
    )
      fail(
        label +
          ": a child with this name is already recorded under these parents. Remove the line or update the existing child's name.",
        409,
      );
    return key;
  }
  let familyId =
    g.unions.find(
      (pair) =>
        parentIds.length === 2 &&
        parentIds.includes(pair.person1_id) &&
        parentIds.includes(pair.person2_id),
    )?.id || null;
  for (const [index, row] of batch.children.entries()) {
    const label = "Child " + (index + 1);
    if (row.action === "new") rejectSiblingDuplicate(row.person, label);
    const child =
      row.action === "update_name" ? existing(row) : await resolve(row, label);
    if (!child) fail(label + ": this person no longer exists.", 409);
    if (selectedChildren.has(child.id))
      fail(label + ": this child is selected on more than one line.");
    selectedChildren.add(child.id);
    const prior = parentLinks.get(child.id) || [];
    if (row.action === "update_name") {
      if (
        !belongsToFamily(prior) ||
        child.is_clan_founder ||
        child.is_clan_head
      )
        fail(
          label +
            ": this child's parents changed or the record is protected. Check the family again.",
          409,
        );
      if (
        Object.entries(row.expected_name).some(
          ([field, value]) => child[field] !== value,
        )
      )
        fail(
          label +
            ": this child's name changed while you were editing. Check matches again before retrying.",
          409,
        );
      if (
        Object.entries(row.person).every(
          ([field, value]) => child[field] === value,
        )
      ) {
        counts.already++;
        continue;
      }
      const key = rejectSiblingDuplicate(row.person, label, child.id);
      await db.query(
        "UPDATE persons SET first_name=$1, middle_name=$2, last_name=$3, suffix=$4, updated_at=now() WHERE id=$5",
        [
          row.person.first_name,
          row.person.middle_name,
          row.person.last_name,
          row.person.suffix,
          child.id,
        ],
      );
      familyNames.set(child.id, key);
      names.add(key);
      counts.updated++;
      continue;
    }
    if (prior.some((id) => !parentIds.includes(id)))
      fail(
        label +
          " (" +
          child.full_name +
          ") already has another parent recorded. Use Change parents / family to correct their record.",
        409,
      );
    if (prior.length === parentIds.length) {
      counts.already++;
      continue;
    }
    const key = rejectSiblingDuplicate(child, label, child.id);
    try {
      const pair = await addParents(db, child.id, parentIds, {
        confirmed: true,
      });
      familyId = pair?.id || null;
    } catch (error) {
      if (error.status || ["23514", "23505", "23503"].includes(error.code))
        fail(
          label + " (" + child.full_name + "): " + error.message,
          error.status || 400,
        );
      throw error;
    }
    counts[row.action === "new" ? "added" : "linked"]++;
    familyNames.set(child.id, key);
    children.push(display(child));
  }
  return {
    parent_id: anchor.id,
    family_id: familyId,
    parents: parents.map(display),
    children,
    ...counts,
  };
}
