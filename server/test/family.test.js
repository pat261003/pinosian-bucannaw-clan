import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { embeddedDatabase, migrate } from "../src/db.js";
import { createApp } from "../src/app.js";
import { importSnapshot } from "../src/transfer.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
let db, app;
before(async () => {
  db = embeddedDatabase(new PGlite());
  await migrate(db, { seedHeads: false });
  app = createApp(db);
});
after(async () => db.close());
test("backup import preserves identities and order, rolls back bad links, and refuses used databases", async () => {
  const source = embeddedDatabase(new PGlite()),
    destination = embeddedDatabase(new PGlite());
  try {
    await migrate(source);
    await migrate(destination);
    const api = createApp(source),
      heads = (await request(api).get("/api/heads")).body;
    const child = (
      await request(api)
        .post("/api/persons")
        .send({
          first_name: "Transfer child",
          gender: "Unknown",
          relation: { type: "child", person_id: heads[0].id },
        })
    ).body;
    await source.query("UPDATE persons SET sibling_order=1 WHERE id=$1", [
      child.id,
    ]);
    const data = {
      format: 1,
      people: (await source.query("SELECT *,birth_date::text FROM persons"))
        .rows,
      unions: (await source.query("SELECT * FROM unions")).rows,
      links: (await source.query("SELECT * FROM parent_child_relationships"))
        .rows,
      heads: (await source.query("SELECT * FROM clan_heads")).rows,
    };
    const bad = structuredClone(data);
    bad.links[0].parent_id = "00000000-0000-4000-8000-000000000000";
    await assert.rejects(() => importSnapshot(destination, bad));
    assert.equal(
      (await destination.query("SELECT count(*)::int AS n FROM persons"))
        .rows[0].n,
      2,
    );
    await importSnapshot(destination, data);
    const imported = (
      await request(createApp(destination)).get("/api/persons/" + child.id)
    ).body;
    assert.equal(imported.sibling_order, 1);
    assert.equal(imported.parents.length, 2);
    assert.equal(imported.gender, "Unknown");
    await assert.rejects(
      () => importSnapshot(destination, data),
      /destination already/,
    );
    await migrate(destination);
    assert.equal(
      (await destination.query("SELECT count(*)::int AS n FROM persons"))
        .rows[0].n,
      3,
    );
  } finally {
    await source.close();
    await destination.close();
  }
});
test("clan heads are seeded once, editable, and revision changes persist", async () => {
  const isolated = embeddedDatabase(new PGlite());
  try {
    await migrate(isolated);
    const service = createApp(isolated),
      heads = (await request(service).get("/api/heads")).body;
    assert.deepEqual(
      heads.map((p) => p.first_name),
      ["Pinosian", "Bucannaw"],
    );
    assert.ok(
      heads.every((p) => p.gender === "Unknown" && p.birth_date === null),
    );
    const revision = (await request(service).get("/api/revision")).body
      .revision;
    const update = await request(service)
      .put("/api/persons/" + heads[0].id)
      .send({ first_name: "Pinosian", gender: "Female" });
    assert.equal(update.status, 200);
    assert.notEqual(
      (await request(service).get("/api/revision")).body.revision,
      revision,
    );
    await migrate(isolated);
    assert.equal((await request(service).get("/api/stats")).body.members, 2);
    assert.equal(
      (await request(service).get("/api/persons/" + heads[0].id)).body.gender,
      "Female",
    );
    assert.equal(
      (await request(service).get("/api/persons/" + heads[0].id + "/spouses"))
        .body[0].id,
      heads[1].id,
    );
    for (const head of heads) {
      const child = await request(service)
        .post("/api/persons")
        .send({
          gender: "Female",
          relation: { type: "child", person_id: head.id },
        });
      assert.equal(child.status, 201);
      const parents = (
        await request(service).get("/api/persons/" + child.body.id + "/parents")
      ).body;
      assert.deepEqual(
        new Set(parents.map((p) => p.id)),
        new Set(heads.map((h) => h.id)),
      );
      assert.equal(
        (
          await request(service).delete(
            "/api/relationships/" + parents[0].relationship_id,
          )
        ).status,
        409,
      );
      assert.equal(
        (
          await request(service)
            .post("/api/persons")
            .send({
              gender: "Male",
              relation: { type: "spouse", person_id: head.id },
            })
        ).status,
        400,
      );
    }
    const outsider = (
      await request(service).post("/api/persons").send({ gender: "Male" })
    ).body;
    assert.equal(
      (
        await request(service)
          .post("/api/persons")
          .send({
            gender: "Female",
            relation: {
              type: "child",
              person_id: heads[0].id,
              other_parent_id: outsider.id,
            },
          })
      ).status,
      400,
    );
    const unlinked = (
      await request(service).post("/api/persons").send({ gender: "Female" })
    ).body;
    assert.equal(
      (
        await request(service)
          .post("/api/relationships/parent-child")
          .send({ parent_id: heads[1].id, child_id: unlinked.id })
      ).status,
      201,
    );
    assert.equal(
      (await request(service).get("/api/persons/" + unlinked.id + "/parents"))
        .body.length,
      2,
    );
  } finally {
    await isolated.close();
  }
});
const person = (first_name, gender = "Male") => ({
  first_name,
  last_name: "Test Family",
  birth_date: "1970-01-01",
  gender,
});
test("delete and move preserve other relatives, reject cycles, and protect heads", async () => {
  const database = embeddedDatabase(new PGlite());
  try {
    await migrate(database);
    const service = createApp(database),
      heads = (await request(service).get("/api/heads")).body;
    const create = async (first_name, relation) => {
      const r = await request(service)
        .post("/api/persons")
        .send({ first_name, gender: "Female", relation });
      assert.equal(r.status, 201);
      return r.body;
    };
    const target = await create("Wrong entry", {
      type: "child",
      person_id: heads[0].id,
    });
    const partner = await create("Surviving partner", {
      type: "spouse",
      person_id: target.id,
    });
    const child = await create("Surviving child", {
      type: "child",
      person_id: target.id,
      other_parent_id: partner.id,
    });
    const grandchild = await create("Surviving grandchild", {
      type: "child",
      person_id: child.id,
    });
    const otherParent = await create("Correct parent");
    const move = (id, parents) =>
      request(service)
        .put("/api/persons/" + id + "/parents")
        .send({ parent_ids: parents });
    assert.equal((await move(target.id, [otherParent.id])).status, 200);
    assert.deepEqual(
      (
        await request(service).get("/api/persons/" + target.id + "/parents")
      ).body.map((p) => p.id),
      [otherParent.id],
    );
    assert.equal((await move(target.id, [grandchild.id])).status, 400);
    assert.deepEqual(
      (
        await request(service).get("/api/persons/" + target.id + "/parents")
      ).body.map((p) => p.id),
      [otherParent.id],
    );
    assert.equal((await move(target.id, [heads[1].id])).status, 200);
    assert.equal(
      (await request(service).get("/api/persons/" + target.id + "/parents"))
        .body.length,
      2,
    );
    const revision = (await request(service).get("/api/revision")).body
      .revision;
    assert.equal(
      (await request(service).delete("/api/persons/" + target.id)).status,
      200,
    );
    assert.equal(
      (await request(service).get("/api/persons/" + target.id)).status,
      404,
    );
    assert.notEqual(
      (await request(service).get("/api/revision")).body.revision,
      revision,
    );
    for (const member of [partner, child, grandchild, otherParent, ...heads])
      assert.equal(
        (await request(service).get("/api/persons/" + member.id)).status,
        200,
      );
    assert.deepEqual(
      (
        await request(service).get("/api/persons/" + child.id + "/parents")
      ).body.map((p) => p.id),
      [partner.id],
    );
    assert.equal(
      (await request(service).get("/api/tree/" + partner.id)).body.family
        .partner,
      null,
    );
    assert.equal(
      (await request(service).get("/api/persons/" + grandchild.id + "/parents"))
        .body[0].id,
      child.id,
    );
    for (const head of heads) {
      assert.equal(
        (await request(service).delete("/api/persons/" + head.id)).status,
        409,
      );
      assert.equal((await move(head.id, [otherParent.id])).status, 409);
    }
  } finally {
    await database.close();
  }
});
const post = (path, body) =>
  request(app)
    .post("/api" + path)
    .send(body);
const get = (path) => request(app).get("/api" + path);
async function add(label, gender, relation) {
  const r = await post("/persons", { ...person(label, gender), relation });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
test("optional names and birth date; gender remains required; shared editing", async () => {
  assert.equal((await get("/stats")).body.members, 0);
  for (const body of [
    { gender: "Female" },
    { first_name: "Only first", gender: "Male" },
    { last_name: "Only surname", birth_date: "", gender: "Female" },
  ]) {
    const result = await post("/persons", body);
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.birth_date, null);
  }
  for (const body of [
    {},
    { gender: "" },
    { gender: "Male", birth_date: "2999-01-01" },
    { gender: "Female", birth_date: "2023-02-29" },
  ])
    assert.equal((await post("/persons", body)).status, 400);
});
for (const gender of ["Male", "Female"])
  test(`three partners, disjoint children, and ancestry with central ${gender}`, async () => {
    const central = await add("Central " + gender, gender),
      partners = [],
      children = [];
    for (let i = 0; i < 3; i++) {
      const spouse = await add(
        `Partner ${gender} ${i}`,
        gender === "Male" ? "Female" : "Male",
        { type: "spouse", person_id: central.id },
      );
      partners.push(spouse);
      const own = [];
      for (let j = 0; j < (i === 2 ? 1 : 2); j++)
        own.push(
          await add(`Child ${gender} ${i} ${j}`, "Female", {
            type: "child",
            person_id: central.id,
            other_parent_id: spouse.id,
          }),
        );
      children.push(own);
    }
    const details = (await get("/persons/" + central.id)).body;
    assert.equal(details.families.length, 3);
    for (let i = 0; i < 3; i++) {
      const family = details.families.find(
        (f) => f.partner.id === partners[i].id,
      );
      const listed = (await get(`/unions/${family.id}/children`)).body.items;
      assert.deepEqual(
        new Set(listed.map((p) => p.id)),
        new Set(children[i].map((p) => p.id)),
      );
      const tree = (await get(`/tree/${central.id}?union=${family.id}`)).body;
      assert.equal(tree.children.total, i === 2 ? 1 : 2);
      for (const child of children[i])
        assert.deepEqual(
          new Set(
            (await get(`/persons/${child.id}/parents`)).body.map((p) => p.id),
          ),
          new Set([central.id, partners[i].id]),
        );
    }
    const grandchild = await add("Grandchild " + gender, "Male", {
      type: "child",
      person_id: children[0][0].id,
    });
    assert.equal((await get("/persons/" + grandchild.id)).body.generation, 3);
    const incoming = await add("Incoming ancestor " + gender, "Male", {
      type: "parent",
      person_id: partners[0].id,
    });
    assert.equal((await get("/persons/" + central.id)).body.generation, 1);
    assert.ok(
      !(await get("/persons/" + central.id)).body.branches.includes(
        incoming.id,
      ),
    );
    assert.equal(
      (
        await post("/relationships/parent-child", {
          parent_id: grandchild.id,
          child_id: central.id,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post("/unions", {
          person1_id: partners[0].id,
          person2_id: central.id,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await post("/unions", {
          person1_id: central.id,
          person2_id: central.id,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post("/relationships/parent-child", {
          parent_id: central.id,
          child_id: central.id,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post("/relationships/parent-child", {
          parent_id: central.id,
          child_id: children[0][0].id,
        })
      ).status,
      409,
    );
  });
test("complete a single-parent family later; edit, search, duplicates, and remove an incorrect link", async () => {
  const parent = await add("Single parent", "Female"),
    child = await add("Single child", "Male", {
      type: "child",
      person_id: parent.id,
    });
  let details = (await get("/persons/" + parent.id)).body;
  assert.equal(details.families[0].partner, null);
  const second = await add("Later parent", "Male");
  assert.equal(
    (
      await post("/relationships/parent-child", {
        parent_id: second.id,
        child_id: child.id,
      })
    ).status,
    201,
  );
  details = (await get("/persons/" + child.id)).body;
  assert.equal(details.parents.length, 2);
  assert.equal(
    (await get("/persons/" + parent.id)).body.families[0].child_count,
    1,
  );
  const third = await add("Third parent", "Male");
  assert.equal(
    (
      await post("/relationships/parent-child", {
        parent_id: third.id,
        child_id: child.id,
      })
    ).status,
    400,
  );
  const duplicate = await post("/persons", person("Single child"));
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.duplicates[0].parents.length, 2);
  assert.equal(
    (
      await post("/persons", {
        ...person("Single child"),
        allow_duplicate: true,
      })
    ).status,
    201,
  );
  assert.equal((await get("/search?q=SINGLE%20CH")).body.total, 2);
  const edited = await request(app)
    .put("/api/persons/" + child.id)
    .send({
      ...person("Edited child"),
      notes: "Preserved story",
      current_location: "Somewhere",
    });
  assert.equal(edited.status, 200);
  assert.equal(
    (await get("/persons/" + child.id)).body.notes,
    "Preserved story",
  );
  assert.equal(
    (
      await request(app).delete(
        "/api/relationships/" + details.parents[0].relationship_id,
      )
    ).status,
    200,
  );
  assert.equal((await get("/persons/" + child.id)).body.parents.length, 1);
});
test("failed mutations roll back the newly created person", async () => {
  const count = (await get("/stats")).body.members;
  const response = await post("/persons", {
    ...person("Rollback"),
    relation: {
      type: "child",
      person_id: "00000000-0000-4000-8000-000000000000",
    },
  });
  assert.equal(response.status, 404);
  assert.equal((await get("/stats")).body.members, count);
});
test("PostgreSQL engine persists records after closing and reopening the database", async () => {
  const directory = await mkdtemp(join(tmpdir(), "reunion-test-"));
  let persistent;
  try {
    persistent = embeddedDatabase(new PGlite(directory));
    await migrate(persistent, { seedHeads: false });
    await persistent.query(
      "INSERT INTO persons(first_name,last_name,birth_date,gender) VALUES($1,$2,$3,$4)",
      ["Persistence", "Test", "1970-01-01", "Female"],
    );
    await persistent.close();
    persistent = embeddedDatabase(new PGlite(directory));
    assert.equal(
      (await persistent.query("SELECT count(*)::int AS count FROM persons"))
        .rows[0].count,
      1,
    );
  } finally {
    await persistent?.close();
    if (
      dirname(resolve(directory)) === resolve(tmpdir()) &&
      basename(directory).startsWith("reunion-test-")
    )
      await rm(directory, { recursive: true, force: true });
  }
});

test("entry order, automatic birthdays, manual order, stale edits and union consistency", async () => {
  const isolated = embeddedDatabase(new PGlite());
  try {
    await migrate(isolated);
    const service = createApp(isolated),
      heads = (await request(service).get("/api/heads")).body;
    const make = async (first_name, birth_date = null, relation) => {
      const r = await request(service)
        .post("/api/persons")
        .send({ first_name, gender: "Unknown", birth_date, relation });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body;
    };
    const z = await make("Z root"),
      a = await make("A root");
    const roots = (await request(service).get("/api/branches")).body.items;
    assert.ok(
      roots.findIndex((p) => p.id === z.id) <
        roots.findIndex((p) => p.id === a.id),
    );
    const relation = { type: "child", person_id: heads[0].id };
    const unknown = await make("Z child", null, relation),
      young = await make("A child", "2000-01-01", relation),
      old = await make("B child", "1980-01-01", relation),
      tie = await make("C child", "1980-01-01", relation);
    const path = "/api/persons/" + heads[0].id;
    const children = async () =>
      (await request(service).get(path + "/children")).body.items;
    assert.deepEqual(
      (await children()).map((p) => p.id),
      [old.id, tie.id, young.id, unknown.id],
    );
    const union_id = (await children())[0].union_id,
      child_ids = [unknown.id, young.id, tie.id, old.id];
    assert.equal(
      (
        await request(service)
          .put(path + "/child-order")
          .send({ union_id, child_ids })
      ).status,
      200,
    );
    assert.deepEqual(
      (await children()).map((p) => p.id),
      child_ids,
    );
    assert.deepEqual(
      (
        await request(service).get("/api/unions/" + union_id + "/children")
      ).body.items.map((p) => p.id),
      child_ids,
    );
    assert.deepEqual(
      (
        await request(service).get("/api/persons/" + heads[1].id + "/children")
      ).body.items.map((p) => p.id),
      child_ids,
    );
    assert.equal(
      (
        await request(service)
          .put(path + "/child-order")
          .send({
            union_id,
            child_ids: [unknown.id, unknown.id, tie.id, old.id],
          })
      ).status,
      409,
    );
    assert.equal(
      (
        await request(service)
          .put(path + "/child-order")
          .send({ union_id, child_ids, automatic: true })
      ).status,
      200,
    );
    assert.deepEqual(
      (await children()).map((p) => p.id),
      [old.id, tie.id, young.id, unknown.id],
    );
    const added = await make("New arrival", null, relation);
    assert.equal(
      (
        await request(service)
          .put(path + "/child-order")
          .send({ union_id, child_ids })
      ).status,
      409,
    );
    assert.equal((await children()).at(-1).id, added.id);
    await request(service)
      .put(path + "/child-order")
      .send({ union_id, child_ids: [...child_ids, added.id] })
      .expect(200);
    await request(service)
      .put("/api/persons/" + unknown.id + "/parents")
      .send({ parent_ids: [z.id] })
      .expect(200);
    assert.equal(
      (await request(service).get("/api/persons/" + unknown.id)).body
        .sibling_order,
      null,
    );
    assert.equal(
      (await request(service).get(path + "/children?offset=Infinity&limit=NaN"))
        .status,
      200,
    );
  } finally {
    await isolated.close();
  }
});

test("confirmed parent links reject stale or different parents without moving the child", async () => {
  const create = async (first_name) =>
    (
      await request(app)
        .post("/api/persons")
        .send({ first_name, gender: "Unknown" })
        .expect(201)
    ).body.id;
  const first = await create("Confirmed first parent");
  const second = await create("Confirmed second parent");
  const other = await create("Different parent");
  const child = await create("Confirmed link child");
  const link = (parent_id, other_parent_id, confirmed_parents) =>
    request(app)
      .post("/api/relationships/parent-child")
      .send({ child_id: child, parent_id, other_parent_id, confirmed_parents });
  await link(first).expect(201);
  await link(other, undefined, true).expect(409);
  await request(app)
    .put("/api/persons/" + child + "/parents")
    .send({ parent_ids: [other, second], expected_parent_ids: [other] })
    .expect(409);
  await link(first, second, true).expect(201);
  const read = await request(app)
    .get("/api/persons/" + child + "/parents")
    .expect(200);
  assert.deepEqual(
    new Set(read.body.map((p) => p.id)),
    new Set([first, second]),
  );
});

test("a drafted second parent is saved with the child and rolls back on a failed link", async () => {
  const create = async (first_name) =>
    (
      await request(app)
        .post("/api/persons")
        .send({ first_name, gender: "Unknown" })
        .expect(201)
    ).body.id;
  const first = await create("Atomic first parent");
  const child = await create("Atomic existing child");
  const submit = (parent, draft) =>
    request(app)
      .post("/api/relationships/parent-child")
      .send({
        child_id: child,
        parent_id: parent,
        confirmed_parents: true,
        new_other_parent: { first_name: draft, gender: "Unknown" },
      });
  await submit(child, "Rolled back other parent").expect(400);
  const search = async (q) =>
    (await request(app).get("/api/search").query({ q }).expect(200)).body;
  assert.equal((await search("Rolled back other parent")).total, 0);
  await submit(first, "Atomic second parent").expect(201);
  const parents = (
    await request(app)
      .get("/api/persons/" + child + "/parents")
      .expect(200)
  ).body;
  assert.deepEqual(parents.map((p) => p.full_name).sort(), [
    "Atomic first parent",
    "Atomic second parent",
  ]);
  const stale = await request(app)
    .put("/api/persons/" + child + "/parents")
    .send({ parent_ids: [first], expected_parent_ids: [first] })
    .expect(409);
  assert.equal(stale.body.code, "parents_changed");
  assert.equal(stale.body.parents.length, 2);

  await request(app)
    .post("/api/persons")
    .send({
      first_name: "New atomic child",
      gender: "Unknown",
      relation: {
        type: "child",
        person_id: first,
        new_other_parent: {
          first_name: "Atomic second parent",
          gender: "Unknown",
        },
      },
    })
    .expect(409);
  assert.equal((await search("New atomic child")).total, 0);
});

test("six clan founders are protected and a cross-clan child has one record in both branches", async () => {
  const isolated = embeddedDatabase(new PGlite());
  try {
    await migrate(isolated);
    const service = createApp(isolated);
    const api = request(service);
    const heads = (await api.get("/api/heads").expect(200)).body;
    const add = (first_name, relation) =>
      api
        .post("/api/persons")
        .send({ first_name, gender: "Unknown", relation });
    const founders = [];
    for (let i = 1; i <= 6; i++) {
      founders.push(
        (
          await add("Founding Clan " + i, {
            type: "child",
            person_id: heads[0].id,
          }).expect(201)
        ).body,
      );
    }
    const first = founders[0].id,
      second = founders[1].id;
    assert.deepEqual(
      (await api.get("/api/clans").expect(200)).body.map((p) => p.id),
      founders.map((p) => p.id),
    );
    await add("Seventh Clan", { type: "child", person_id: heads[0].id }).expect(
      409,
    );
    await add("Founder Partner", { type: "spouse", person_id: first }).expect(
      409,
    );
    await api
      .put("/api/persons/" + first)
      .send({ first_name: "Changed", gender: "Unknown" })
      .expect(409);
    await api.delete("/api/persons/" + first).expect(409);
    await api
      .put("/api/persons/" + first + "/parents")
      .send({ parent_ids: [second] })
      .expect(409);
    const headPerson = (
      await api.get("/api/persons/" + heads[0].id).expect(200)
    ).body;
    await api
      .post("/api/unions/" + headPerson.families[0].id + "/children")
      .send({ child_id: founders[1].id })
      .expect(409);
    const founder = (await api.get("/api/persons/" + first).expect(200)).body;
    await api
      .delete("/api/relationships/" + founder.parents[0].relationship_id)
      .expect(409);
    await api
      .put("/api/persons/" + heads[0].id + "/child-order")
      .send({
        union_id: headPerson.families[0].id,
        child_ids: founders.map((p) => p.id).reverse(),
      })
      .expect(409);
    const a = (
      await add("First Clan Descendant", {
        type: "child",
        person_id: first,
      }).expect(201)
    ).body;
    const b = (
      await add("Second Clan Descendant", {
        type: "child",
        person_id: second,
      }).expect(201)
    ).body;
    await api
      .post("/api/unions")
      .send({ person1_id: first, person2_id: b.id })
      .expect(409);
    await api
      .post("/api/relationships/parent-child")
      .send({ parent_id: b.id, child_id: a.id })
      .expect(409);
    const c = (
      await add("Shared Descendant", {
        type: "child",
        person_id: a.id,
        other_parent_id: b.id,
      }).expect(201)
    ).body;
    for (const clan of [first, second]) {
      const search = (
        await api
          .get("/api/search")
          .query({ clan, q: "Shared Descendant" })
          .expect(200)
      ).body;
      assert.deepEqual(
        search.items.map((p) => p.id),
        [c.id],
      );
      assert.equal(search.items[0].search_path[0].id, clan);
      const branch = (
        await api
          .get("/api/tree/" + c.id)
          .query({ clan })
          .expect(200)
      ).body.person;
      assert.equal(branch.tree_path.members[0].id, clan);
    }
    const existing = (await add("Existing Unlinked Member").expect(201)).body;
    await api
      .post("/api/relationships/parent-child")
      .send({
        parent_id: first,
        child_id: existing.id,
        confirmed_parents: true,
      })
      .expect(201);
    const linked = (await api.get("/api/persons/" + existing.id).expect(200))
      .body;
    assert.deepEqual(
      linked.parents.map((p) => p.id),
      [first],
    );
  } finally {
    await isolated.close();
  }
});

test("family batches reuse people, separate partners and roll back invalid rows", async () => {
  const isolated = embeddedDatabase(new PGlite());
  try {
    await migrate(isolated);
    const api = request(createApp(isolated));
    const heads = (await api.get("/api/heads").expect(200)).body;
    const add = async (first_name, relation) =>
      (
        await api
          .post("/api/persons")
          .send({ first_name, gender: "Unknown", relation })
          .expect(201)
      ).body;
    const founders = [];
    for (let i = 0; i < 6; i++)
      founders.push(
        await add("Batch Founder " + i, {
          type: "child",
          person_id: heads[0].id,
        }),
      );
    const founder = founders[0].id;
    const anchor = await add("Batch Anchor", {
      type: "child",
      person_id: founder,
    });
    const existing = await add("Recorded Child");
    const unrelated = await add("Unrelated Parent");
    const conflict = await add("Child With Parent", {
      type: "child",
      person_id: unrelated.id,
    });
    const use = (id) => ({ action: "existing", id });
    const create = (first_name, confirmed_distinct = false) => ({
      action: "new",
      person: { first_name },
      confirmed_distinct,
    });
    const save = (parents, children) =>
      api.post("/api/family-batches").send({ parents, children });
    const matches = async (...names) =>
      (
        await api
          .post("/api/family-batches/matches")
          .send({ names })
          .expect(200)
      ).body;
    await save(
      [use(founder), create("Forbidden Partner")],
      [create("Forbidden Child")],
    ).expect(409);
    await save(
      [use(anchor.id), create("Rollback Partner")],
      [create("Rollback Child"), use(conflict.id)],
    ).expect(409);
    assert.deepEqual(
      await matches("Rollback Partner", "Rollback Child", "Forbidden Partner"),
      [[], [], []],
    );
    const one = (
      await save(
        [use(anchor.id), create("First Batch Partner")],
        [use(existing.id), create("New Sibling")],
      ).expect(201)
    ).body;
    assert.equal(one.added, 1);
    assert.equal(one.linked, 1);
    assert.equal(one.parent_id, anchor.id);
    assert.equal(one.children[0].id, existing.id);
    assert.equal(one.children[1].full_name, "New Sibling");
    const next = (
      await save(
        [use(one.children[1].id), create("Next Batch Partner")],
        [
          {
            ...create("Next Batch Child"),
            person: {
              first_name: "Next Batch Child",
              gender: "Female",
              birth_date: "2000-02-29",
              life_status: "Living",
              birth_place: "Test birthplace",
              current_location: "Test location",
              notes: "Test notes",
            },
          },
        ],
      ).expect(201)
    ).body;
    assert.equal(next.parent_id, one.children[1].id);
    assert.equal(next.children[0].full_name, "Next Batch Child");
    const nextChild = (
      await api.get("/api/persons/" + next.children[0].id).expect(200)
    ).body;
    assert.equal(nextChild.gender, "Female");
    assert.equal(nextChild.birth_date, "2000-02-29");
    assert.equal(nextChild.life_status, "Living");
    assert.equal(nextChild.birth_place, "Test birthplace");
    assert.equal(nextChild.current_location, "Test location");
    assert.equal(nextChild.notes, "Test notes");
    const already = (
      await save(
        one.parents.map((p) => use(p.id)),
        [use(existing.id)],
      ).expect(201)
    ).body;
    assert.equal(already.already, 1);
    assert.deepEqual(already.children, []);
    const firstPair = one.parents.map((p) => use(p.id));
    await save(firstPair, [create(" recorded  child ", true)]).expect(409);
    const [recorded] = await matches("Recorded Child");
    const rename = {
      action: "update_name",
      id: existing.id,
      expected_name: recorded[0].name_fields,
      person: { first_name: "Corrected Recorded Child" },
    };
    await save(firstPair, [rename, create("New Sibling", true)]).expect(409);
    assert.equal((await matches("Recorded Child"))[0][0].id, existing.id);
    assert.equal((await save(firstPair, [rename]).expect(201)).body.updated, 1);
    await save(firstPair, [rename]).expect(409);
    const renamed = (await api.get("/api/persons/" + existing.id).expect(200))
      .body;
    assert.equal(renamed.full_name, "Corrected Recorded Child");
    assert.deepEqual(
      new Set(renamed.parents.map((p) => p.id)),
      new Set(one.parents.map((p) => p.id)),
    );
    const two = (
      await save(
        [use(anchor.id), create("Other Batch Partner")],
        [create("Other Sibling")],
      ).expect(201)
    ).body;
    assert.notEqual(one.family_id, two.family_id);
    await save([use(anchor.id)], [create("Corrected Recorded Child")]).expect(
      409,
    );
    await save(
      [use(anchor.id)],
      [create("Corrected Recorded Child", true)],
    ).expect(201);
    const [sameName] = await matches(" corrected recorded  child ");
    assert.equal(sameName.length, 2);
    assert.ok(
      sameName.some((match) => match.parents.includes("First Batch Partner")),
    );
    const solo = (
      await save([use(founder)], [create("New Founder Descendant")]).expect(201)
    ).body;
    assert.equal(solo.family_id, null);
    assert.equal(solo.added, 1);
    const details = (await api.get("/api/persons/" + anchor.id).expect(200))
      .body;
    assert.equal(
      details.families.find((f) => f.id === one.family_id).child_count,
      2,
    );
    assert.equal(
      details.families.find((f) => f.id === two.family_id).child_count,
      1,
    );
  } finally {
    await isolated.close();
  }
});
