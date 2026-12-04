import { z } from "zod";
export const idSchema = z.uuid();
const text = (n) => z.string().trim().max(n).default("");
export const personSchema = z.object({
  first_name: text(100),
  middle_name: text(100),
  last_name: text(100),
  suffix: text(30),
  birth_date: z.preprocess(
    (value) => (value === "" || value === undefined ? null : value),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((s) => {
        const d = new Date(s + "T00:00:00Z");
        return (
          !isNaN(d) &&
          d.toISOString().slice(0, 10) === s &&
          s <= new Date().toISOString().slice(0, 10) &&
          s >= "0001-01-01"
        );
      }, "Enter a valid birth date that is not in the future.")
      .nullable(),
  ),
  life_status: z.enum(["Living", "Deceased", "Unknown"]).default("Unknown"),
  gender: z.enum(["Male", "Female", "Other", "Unknown"]),
  birth_place: text(200),
  current_location: text(200),
  notes: text(5000),
});
export const fullName = (p) =>
  [p.first_name, p.middle_name, p.last_name, p.suffix]
    .filter(Boolean)
    .join(" ") || `Unknown member · ${p.id?.slice(0, 8) || "new"}`;
export function fail(message, status = 400, extra = {}) {
  throw Object.assign(new Error(message), { status, ...extra });
}
export async function graph(db) {
  const snapshot = (
    await db.query(`SELECT
  (SELECT COALESCE(jsonb_agg(p ORDER BY p.entry_order,p.id),'[]'::jsonb) FROM (SELECT persons.*, EXISTS(SELECT 1 FROM clan_heads h WHERE h.person_id=persons.id) AS is_clan_head FROM persons) p) AS people,
  (SELECT COALESCE(jsonb_agg(u ORDER BY u.created_at,u.id),'[]'::jsonb) FROM unions u) AS unions,
  (SELECT COALESCE(jsonb_agg(r),'[]'::jsonb) FROM parent_child_relationships r) AS links`)
  ).rows[0];
  const { people, unions, links } = snapshot,
    byId = new Map(
      people.map((p) => [
        p.id,
        { ...p, generation: 1, branches: [], full_name: fullName(p) },
      ]),
    );
  const children = new Map(),
    counts = new Map(people.map((p) => [p.id, 0]));
  for (const r of links) {
    counts.set(r.child_id, counts.get(r.child_id) + 1);
    if (!children.has(r.parent_id)) children.set(r.parent_id, []);
    children.get(r.parent_id).push(r.child_id);
  }
  const roots = people.filter((p) => counts.get(p.id) === 0).map((p) => p.id),
    queue = [...roots];
  for (const id of roots) byId.get(id).branches = [id];
  for (let i = 0; i < queue.length; i++) {
    const p = byId.get(queue[i]);
    for (const id of children.get(p.id) || []) {
      const c = byId.get(id);
      c.generation = Math.max(c.generation, p.generation + 1);
      c.branches = [...new Set([...c.branches, ...p.branches])];
      counts.set(id, counts.get(id) - 1);
      if (counts.get(id) === 0) queue.push(id);
    }
  }
  // A total ordering avoids inconsistent comparisons when dates are missing.
  const compareChildren = (a, b) =>
    (a.sibling_order ?? Number.MAX_SAFE_INTEGER) -
      (b.sibling_order ?? Number.MAX_SAFE_INTEGER) ||
    (a.birth_date || "9999").localeCompare(b.birth_date || "9999") ||
    Number(a.entry_order) - Number(b.entry_order) ||
    a.id.localeCompare(b.id);
  links.sort((a, b) =>
    compareChildren(byId.get(a.child_id), byId.get(b.child_id)),
  );
  const heads = people.filter((p) => p.is_clan_head).map((p) => p.id);
  const clanIds =
    heads.length === 2
      ? [
          ...new Set(
            links
              .filter(
                (link) =>
                  link.parent_id === heads[0] &&
                  links.some(
                    (other) =>
                      other.parent_id === heads[1] &&
                      other.child_id === link.child_id,
                  ),
              )
              .map((link) => link.child_id),
          ),
        ]
      : [];
  const clans = clanIds.length >= 6 ? clanIds.map((id) => byId.get(id)) : [];
  const founderIds = new Set(clans.map((p) => p.id));
  for (const member of byId.values()) {
    member.is_clan_founder = founderIds.has(member.id);
    member.clan_ids = member.is_clan_founder ? [member.id] : [];
  }
  for (const id of queue) {
    for (const childId of children.get(id) || []) {
      const child = byId.get(childId);
      child.clan_ids = [
        ...new Set([...child.clan_ids, ...byId.get(id).clan_ids]),
      ];
    }
  }
  for (const member of byId.values())
    member.visible_clan_ids = [...member.clan_ids];
  for (const pair of unions) {
    const a = byId.get(pair.person1_id),
      b = byId.get(pair.person2_id);
    a.visible_clan_ids = [...new Set([...a.visible_clan_ids, ...b.clan_ids])];
    b.visible_clan_ids = [...new Set([...b.visible_clan_ids, ...a.clan_ids])];
  }
  return {
    people: [...byId.values()],
    unions,
    links,
    roots,
    byId,
    clans,
    founderIds,
  };
}

// A fresh tree can be seeded until the six shared founding records exist.
export async function protectedFounders(db) {
  const { rows } = await db.query(`
    SELECT r.child_id FROM parent_child_relationships r
    JOIN clan_heads h ON h.person_id=r.parent_id
    GROUP BY r.child_id HAVING count(*)=2
  `);
  return new Set(rows.length >= 6 ? rows.map((row) => row.child_id) : []);
}
export async function ensurePerson(db, id) {
  idSchema.parse(id);
  const p = await db.query("SELECT id FROM persons WHERE id=$1", [id]);
  if (!p.rows.length) fail("Family member not found.", 404);
}
export async function union(db, a, b, reuse = false) {
  const founders = await protectedFounders(db);
  if (founders.has(a) || founders.has(b))
    fail(
      "The six clan founders do not have partner records. Start with their children.",
      409,
    );
  const heads = (await db.query("SELECT person_id FROM clan_heads")).rows.map(
    (h) => h.person_id,
  );
  if (
    (heads.includes(a) || heads.includes(b)) &&
    !(heads.includes(a) && heads.includes(b))
  )
    fail("The clan heads are partners only with each other.");
  await ensurePerson(db, a);
  await ensurePerson(db, b);
  if (a === b) fail("A person cannot be their own partner.");
  const existing = await db.query(
    "SELECT * FROM unions WHERE (person1_id=$1 AND person2_id=$2) OR (person1_id=$2 AND person2_id=$1)",
    [a, b],
  );
  if (existing.rows.length) {
    if (reuse) return existing.rows[0];
    fail("This partnership already exists.", 409);
  }
  return (
    await db.query(
      "INSERT INTO unions(person1_id,person2_id) VALUES($1,$2) RETURNING *",
      [a, b],
    )
  ).rows[0];
}
export async function addParents(
  db,
  child,
  parents,
  { confirmed = false } = {},
) {
  const heads = (await db.query("SELECT person_id FROM clan_heads")).rows.map(
    (h) => h.person_id,
  );
  if (heads.includes(child))
    fail("The clan heads are the starting ancestors of this tree.");
  const founders = await protectedFounders(db);
  if (founders.has(child))
    fail(
      "The six clan founders must stay connected to Pinosian and Bucannaw.",
      409,
    );
  if (founders.size && parents.some((id) => heads.includes(id)))
    fail(
      "The six clans are already recorded. Choose a clan to add a descendant.",
      409,
    );
  if (parents.some((id) => heads.includes(id)))
    parents = [...new Set([...parents, ...heads])];
  await ensurePerson(db, child);
  for (const id of parents) await ensurePerson(db, id);
  const prior = (
    await db.query(
      "SELECT * FROM parent_child_relationships WHERE child_id=$1",
      [child],
    )
  ).rows;
  if (confirmed && prior.some((row) => !parents.includes(row.parent_id)))
    fail(
      "This child already has a different parent recorded. Review their parents before changing the family.",
      409,
    );
  const combined = [...new Set([...prior.map((r) => r.parent_id), ...parents])];
  if (combined.length > 1 && combined.some((id) => founders.has(id)))
    fail(
      "Record the clan founder as the only parent for this generation.",
      409,
    );
  if (combined.includes(child)) fail("A person cannot be their own parent.");
  if (combined.length > 2)
    fail(
      "Two parents are already recorded. Remove an incorrect parent link before adding another.",
    );
  if (parents.every((id) => prior.some((r) => r.parent_id === id)))
    fail("This parent-child relationship already exists.", 409);
  const pair =
    combined.length === 2 ? await union(db, ...combined, true) : null;
  for (const id of combined) {
    if (!prior.some((r) => r.parent_id === id))
      await db.query(
        "INSERT INTO parent_child_relationships(parent_id,child_id,union_id) VALUES($1,$2,$3)",
        [id, child, pair?.id || null],
      );
  }
  await db.query(
    "UPDATE parent_child_relationships SET union_id=$1 WHERE child_id=$2",
    [pair?.id || null, child],
  );
  return pair;
}
export async function createOtherParent(db, draft) {
  try {
    return await createPerson(db, draft);
  } catch (error) {
    if (error.duplicates)
      fail(
        "Possible existing member for the other parent. Choose that member or confirm that this is a different person.",
        409,
        { duplicates: error.duplicates, duplicate_role: "other_parent" },
      );
    throw error;
  }
}

export async function createPerson(db, body) {
  const p = personSchema.parse(body);
  const relation = body.relation
    ? z
        .object({
          type: z.enum(["child", "parent", "spouse"]),
          person_id: idSchema,
          other_parent_id: idSchema.optional(),
          new_other_parent: personSchema
            .extend({ allow_duplicate: z.boolean().optional() })
            .optional(),
        })
        .parse(body.relation)
    : null;
  if (
    relation?.new_other_parent &&
    (relation.type !== "child" || relation.other_parent_id)
  )
    fail("Confirm exactly one other parent.");
  const duplicates = (
    await db.query(
      "SELECT *,birth_date::text FROM persons WHERE (birth_date=$1 OR birth_date IS NULL OR $1::date IS NULL) AND lower(first_name)=lower($2) AND lower(last_name)=lower($3) AND lower(middle_name)=lower($4) AND ($2<>'' OR $3<>'' OR $4<>'')",
      [p.birth_date, p.first_name, p.last_name, p.middle_name],
    )
  ).rows;
  if (duplicates.length && body.allow_duplicate !== true) {
    for (const d of duplicates)
      d.parents = (
        await db.query(
          "SELECT p.*,p.birth_date::text FROM persons p JOIN parent_child_relationships r ON p.id=r.parent_id WHERE r.child_id=$1",
          [d.id],
        )
      ).rows;
    fail("Possible Existing Family Member", 409, { duplicates });
  }
  const keys = Object.keys(p);
  const person = (
    await db.query(
      `INSERT INTO persons(${keys.join(",")}) VALUES(${keys.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING *,birth_date::text`,
      Object.values(p),
    )
  ).rows[0];
  if (relation) {
    if (relation.type === "spouse")
      await union(db, person.id, relation.person_id);
    else if (relation.type === "parent")
      await addParents(db, relation.person_id, [person.id]);
    else {
      const other = relation.new_other_parent
        ? (await createOtherParent(db, relation.new_other_parent)).id
        : relation.other_parent_id;
      await addParents(db, person.id, [
        relation.person_id,
        ...(other ? [other] : []),
      ]);
    }
  }
  return person;
}
