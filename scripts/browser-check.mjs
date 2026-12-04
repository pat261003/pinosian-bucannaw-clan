import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";
import { PGlite } from "@electric-sql/pglite";
import { mkdir } from "node:fs/promises";
import { embeddedDatabase, migrate } from "../server/src/db.js";
import { createApp } from "../server/src/app.js";
const db = embeddedDatabase(new PGlite());
await migrate(db);
const server = createApp(db, { requestsPerMinute: 2000 }).listen(
  3002,
  "127.0.0.1",
);
const vite = await createServer({
  root: "client",
  configFile: "client/vite.config.js",
  server: {
    port: 5174,
    host: "127.0.0.1",
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:3002" },
  },
});
await vite.listen();
let browser;
try {
  await mkdir("test-results", { recursive: true });
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL
      ? { channel: process.env.PLAYWRIGHT_CHANNEL }
      : {}),
  });
  async function switchTree(target, style) {
    const button = target.getByRole("button", {
      name: style === "outline" ? "Family list" : "Visual tree",
      exact: true,
    });
    if (await button.isVisible()) await button.click();
    await expect(
      target.locator(
        style === "outline" ? ".outline-scroll" : ".hierarchy-canvas",
      ),
    ).toBeVisible();
  }
  const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    }),
    errors = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:5174");
  await expect(page.locator(".outline-scroll")).toBeVisible();
  await page.getByRole("button", { name: "Visual tree", exact: true }).click();
  await expect(page.locator(".person-detail h2")).toHaveText("Pinosian");
  await expect(page.locator(".hierarchy-person-pair")).toContainText(
    "Bucannaw",
  );
  await expect(page.locator(".brand img")).toBeVisible();
  await expect(page.locator(".person-detail > .life-status")).toHaveText(
    "Deceased",
  );
  await expect(
    page.getByRole("button", { name: "View Pinosian", exact: true }),
  ).toContainText("Deceased");
  await expect(
    page.getByRole("button", { name: /Editor|Unlock|Login/i }),
  ).toHaveCount(0);
  await expect(
    page.locator("nav, .sidebar, .view-tabs, .workspace-footer, .page-footer"),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Browse all members", exact: true })
    .click();
  await expect(page.locator(".member-card")).toHaveCount(2);
  await page.getByLabel("Search family members").fill("Bucannaw");
  await expect(page.locator(".member-card")).toHaveCount(1);
  await expect(page.locator(".hierarchy-view")).toBeVisible();
  await page.locator(".member-card").click();
  await expect(page.locator(".person-detail h2")).toHaveText("Bucannaw");
  await page
    .getByRole("button", { name: "Back to clan heads", exact: true })
    .click();
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Family tree", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.screenshot({ path: "test-results/fullscreen-desktop.png" });
  await page
    .getByRole("button", { name: "Exit full screen", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  await expect(page.locator(".person-detail h2")).toHaveText("Pinosian");
  await page.screenshot({
    path: "test-results/clan-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Add family member", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Who would you like to add?" }),
  ).toBeVisible();
  await expect(page.locator(".chosen-person")).toContainText("Pinosian");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Child Their son or daughter" })
    .click();
  const form = page.getByRole("dialog");
  await form
    .getByRole("button", { name: "Confirm parents and continue" })
    .click();
  await expect(form.getByLabel("First name")).not.toHaveAttribute("required");
  await expect(form.getByLabel("Last name")).not.toHaveAttribute("required");
  await expect(form.getByLabel("Birth date")).not.toHaveAttribute("required");
  await expect(form.getByLabel(/^Gender/)).toHaveAttribute("required", "");
  await expect(form.getByLabel("Birth place")).not.toBeVisible();
  await form.getByText("More details", { exact: false }).click();
  await expect(form.getByLabel("Birth place")).toBeVisible();
  await form.getByLabel("Birth place").fill("Family hometown");
  await expect(form.getByLabel("Who is the other parent?")).toHaveCount(0);
  await expect(form).toContainText("Parents: Pinosian and Bucannaw");
  await expect(
    page
      .locator(".relative-actions")
      .getByRole("button", { name: "Partner", exact: true }),
  ).toHaveCount(0);
  await form.getByLabel(/^Gender/).selectOption("Unknown");
  await form
    .getByRole("button", { name: "Add family member", exact: true })
    .click();
  await expect(page.locator(".person-detail h2")).toContainText(
    "Unknown member",
  );
  await expect(page.locator(".parent-row")).toHaveCount(2);
  await expect(page.locator(".facts")).toContainText("Not recorded");
  await page
    .locator(".parent-row")
    .getByRole("button", { name: "Pinosian", exact: true })
    .click();
  await expect(page.locator(".generation-children").first()).toContainText(
    "Unknown member",
  );
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await mobile.newPage();
  phone.setDefaultTimeout(15000);
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto("http://127.0.0.1:5174");
  await phone.getByRole("button", { name: "Visual tree", exact: true }).tap();
  await expect(phone.locator(".mobile-clan-brand")).toBeVisible();
  // Mobile browsers without the Fullscreen API still fill the viewport.
  await phone.evaluate(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  await phone.getByRole("button", { name: "Full screen", exact: true }).tap();
  const full = phone.getByRole("dialog", { name: "Family tree", exact: true });
  await expect(full).toBeVisible();
  expect(
    await full.evaluate(
      (el) => Math.abs(el.getBoundingClientRect().height - innerHeight) < 2,
    ),
  ).toBe(true);
  await full.getByRole("button", { name: "Zoom in", exact: true }).tap();
  await expect(full.locator(".canvas-content")).toHaveAttribute(
    "style",
    /scale\(1\./,
  );
  await phone.screenshot({ path: "test-results/fullscreen-mobile.png" });
  await full
    .getByRole("button", { name: "Exit full screen", exact: true })
    .tap();
  await expect(full).toHaveCount(0);
  await phone.setViewportSize({ width: 320, height: 740 });
  expect(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await phone.setViewportSize({ width: 390, height: 844 });
  await expect(phone.locator(".generation-children").first()).toContainText(
    "Unknown member",
  );
  await phone.locator(".generation-children .tree-node").tap();
  await phone.getByRole("button", { name: "Edit", exact: true }).tap();
  await phone.getByLabel("First name").fill("Shared Family Member");
  await phone
    .getByLabel("Living status", { exact: true })
    .selectOption("Living");
  await phone.getByRole("button", { name: "Save changes" }).tap();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "Shared Family Member",
  );
  await expect(page.locator(".generation-children").first()).toContainText(
    "Shared Family Member",
    { timeout: 20000 },
  );
  await expect(phone.locator(".person-detail > .life-status")).toHaveText(
    "Living",
  );
  await expect(page.locator(".generation-children").first()).toContainText(
    "Living",
    { timeout: 20000 },
  );
  await page.reload();
  await page.getByRole("button", { name: "Visual tree", exact: true }).click();
  await expect(page.locator(".generation-children").first()).toContainText(
    "Shared Family Member",
  );
  await phone
    .locator(".parent-row")
    .getByRole("button", { name: "Pinosian", exact: true })
    .tap();
  await phone.getByRole("button", { name: "Edit", exact: true }).tap();
  await expect(phone.getByLabel(/^Gender/)).toHaveValue("Unknown");
  await phone.getByLabel(/^Gender/).selectOption("Female");
  await phone.getByRole("button", { name: "Save changes" }).tap();
  await expect(phone.locator(".facts")).toContainText("Female");
  await phone.getByRole("button", { name: "Zoom in", exact: true }).tap();
  await expect(phone.locator(".canvas-content")).toHaveAttribute(
    "style",
    /scale\(1\./,
  );
  await phone.getByRole("button", { name: "Center tree", exact: true }).tap();
  await expect(phone.locator(".canvas-content")).toHaveAttribute(
    "style",
    /scale\(0\.75\)/,
  );
  expect(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await phone.screenshot({
    path: "test-results/clan-mobile.png",
    fullPage: true,
  });
  await phone
    .locator(".relative-actions")
    .getByRole("button", { name: "Child", exact: true })
    .tap();
  await phone.screenshot({
    path: "test-results/clan-mobile-form.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  await phone.getByRole("button", { name: "Close dialog", exact: true }).tap();
  await phone.locator(".generation-children .tree-node").tap();
  await phone
    .getByRole("button", { name: "Change parents / family", exact: true })
    .tap();
  await phone
    .getByRole("dialog")
    .getByRole("button", { name: /Bucannaw/ })
    .tap();
  await expect(phone.getByRole("dialog")).toContainText(
    "Bucannaw and Pinosian",
  );
  await phone
    .getByRole("button", { name: "Confirm and save parents", exact: true })
    .tap();
  await expect(phone.getByRole("dialog")).toHaveCount(0);
  await phone.getByRole("button", { name: "Delete person", exact: true }).tap();
  await expect(phone.getByRole("dialog")).toContainText("Shared Family Member");
  await phone.getByRole("button", { name: "Keep person", exact: true }).tap();
  await page.locator(".generation-children .tree-node").click();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "Shared Family Member",
  );
  await phone.getByRole("button", { name: "Delete person", exact: true }).tap();
  await phone.screenshot({
    path: "test-results/delete-confirmation-mobile.png",
    fullPage: true,
  });
  await phone
    .getByRole("dialog")
    .getByRole("button", { name: "Delete person", exact: true })
    .tap();
  await expect(phone.getByRole("dialog")).toHaveCount(0);
  await expect(phone.locator(".member-card")).toHaveCount(2);
  await expect(page.locator(".person-detail")).toHaveCount(0, {
    timeout: 20000,
  });
  await expect(phone.locator(".directory")).not.toContainText(
    "Shared Family Member",
  );
  await phone
    .getByRole("button", { name: "Back to clan heads", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText("Pinosian");
  await expect(
    phone.getByRole("button", { name: "Delete person", exact: true }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);

  const addFixture = async (first_name, relation, birth_date = null) => {
    const response = await page.request.post(
      "http://127.0.0.1:3002/api/persons",
      { data: { first_name, gender: "Unknown", birth_date, relation } },
    );
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const grandchild = await addFixture("Grandchild entered first");
  const heads = await (
    await page.request.get("http://127.0.0.1:3002/api/heads")
  ).json();
  const older = await addFixture(
    "Z eldest",
    { type: "child", person_id: heads[0].id },
    "1950-01-01",
  );
  const younger = await addFixture(
    "A youngest",
    { type: "child", person_id: heads[0].id },
    "1970-01-01",
  );
  await page.request.put(
    "http://127.0.0.1:3002/api/persons/" + grandchild.id + "/parents",
    { data: { parent_ids: [older.id] } },
  );
  await page.reload();
  await page.getByRole("button", { name: "Visual tree", exact: true }).click();
  await expect(
    page.locator('[data-generation="1"] > .hierarchy-person-heading'),
  ).toContainText("Pinosian");
  await expect(
    page.locator('[data-person-id="' + grandchild.id + '"]'),
  ).toHaveAttribute("data-generation", "3");
  await page
    .getByRole("button", { name: "View Grandchild entered first", exact: true })
    .click();
  await expect(page.locator(".person-detail h2")).toHaveText(
    "Grandchild entered first",
  );
  await expect(
    page.locator('[data-generation="1"] > .hierarchy-person-heading'),
  ).toContainText("Bucannaw");
  await switchTree(page, "outline");
  await expect(page.locator(".outline-scroll")).toContainText(
    "Grandchild entered first",
  );
  await page
    .getByRole("button", { name: "Arrange children", exact: true })
    .click();
  await expect(page.locator(".child-order-editor li").first()).toContainText(
    "Z eldest",
  );
  await page
    .getByRole("button", { name: "Move A youngest earlier", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save birth order", exact: true })
    .click();
  await expect(page.locator(".child-order-editor")).toHaveCount(0);
  await expect(
    page
      .locator(".outline-children")
      .first()
      .locator(":scope > .outline-person")
      .first(),
  ).toHaveAttribute("data-person-id", younger.id);
  await page.screenshot({
    path: "test-results/simple-tree-desktop.png",
    fullPage: true,
  });
  await phone.reload();
  await switchTree(phone, "outline");
  await expect(
    phone
      .locator(".outline-children")
      .first()
      .locator(":scope > .outline-person")
      .first(),
  ).toHaveAttribute("data-person-id", younger.id);
  await phone
    .getByRole("button", { name: "Expand family of Z eldest", exact: true })
    .tap();
  await expect(phone.locator(".outline-scroll")).toContainText(
    "Grandchild entered first",
  );
  expect(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await phone
    .getByRole("button", { name: "Arrange children", exact: true })
    .tap();
  await expect(
    phone.getByRole("dialog", { name: "Arrange children" }),
  ).toBeVisible();
  expect(
    await phone
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await phone.screenshot({
    path: "test-results/arrange-children-mobile.png",
    fullPage: true,
  });
  await phone.getByRole("button", { name: "Cancel", exact: true }).tap();
  await phone.screenshot({
    path: "test-results/simple-tree-mobile.png",
    fullPage: true,
  });
  await switchTree(page, "generations");
  await expect(
    page.locator('[data-person-id="' + grandchild.id + '"]'),
  ).toHaveAttribute("data-generation", "3");
  await page.screenshot({
    path: "test-results/generation-tree-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  const primary = await addFixture("Couple Test Parent", {
    type: "child",
    person_id: heads[0].id,
  });
  const partner = await addFixture("Couple Test Partner", {
    type: "spouse",
    person_id: primary.id,
  });
  const searchFor = async (browserPage, label) => {
    await browserPage
      .getByRole("textbox", { name: "Search family members" })
      .fill(label);
    await browserPage
      .locator(".member-card")
      .filter({ hasText: label })
      .click();
    await expect(browserPage.locator(".person-detail h2")).toHaveText(label);
  };
  const startChild = async () => {
    await phone
      .locator(".relative-actions")
      .getByRole("button", { name: "Child", exact: true })
      .tap();
    return phone.getByRole("dialog", { name: "Add a child", exact: true });
  };
  await phone.reload();
  await searchFor(phone, "Couple Test Partner");
  let childForm = await startChild();
  await expect(
    childForm.getByRole("radio", {
      name: "Couple Test Partner and Couple Test Parent",
    }),
  ).toBeChecked();
  await childForm
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await childForm.getByLabel("First name").fill("Confirmed Couple Child");
  await childForm.getByLabel("Gender").selectOption("Unknown");
  await childForm.getByRole("button", { name: "Change parents" }).tap();
  await childForm
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await expect(childForm.getByLabel("First name")).toHaveValue(
    "Confirmed Couple Child",
  );
  await childForm
    .getByRole("button", { name: "Add family member", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "Confirmed Couple Child",
  );
  await expect(phone.locator(".parent-row")).toHaveCount(2);
  for (const parent of [primary, partner]) {
    const response = await page.request.get(
      "http://127.0.0.1:3002/api/print?root=" + parent.id + "&scope=immediate",
    );
    expect(
      (await response.json()).people.some(
        (p) => p.full_name === "Confirmed Couple Child",
      ),
    ).toBe(true);
  }
  await addFixture("Another Partner", {
    type: "spouse",
    person_id: primary.id,
  });
  await searchFor(phone, "Couple Test Parent");
  childForm = await startChild();
  await expect(
    childForm.getByRole("button", { name: "Confirm parents and continue" }),
  ).toBeDisabled();
  await childForm
    .getByRole("radio", {
      name: "Couple Test Parent only. Other parent unknown.",
    })
    .check();
  await childForm
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await childForm.getByLabel("First name").fill("Review This Child");
  await childForm.getByLabel("Gender").selectOption("Unknown");
  await childForm
    .getByRole("button", { name: "Add family member", exact: true })
    .tap();
  await phone
    .getByRole("button", { name: "Review other parent", exact: true })
    .tap();
  const review = phone.getByRole("dialog", {
    name: "Review other parent",
    exact: true,
  });
  await expect(review).toBeVisible();
  await expect(
    review.getByRole("radio", {
      name: "Couple Test Parent and Another Partner",
    }),
  ).toBeVisible();
  await review
    .getByRole("radio", { name: "Couple Test Parent and Another Partner" })
    .check();
  await review.getByRole("button", { name: "Confirm and save parents" }).tap();
  await expect(phone.locator(".parent-row")).toHaveCount(2);
  await expect(
    phone.locator(".parent-row").filter({ hasText: "Another Partner" }),
  ).toBeVisible();
  const anchorName = "Wide " + "LongName".repeat(11);
  const unlinked = await addFixture("Existing Child To Link");
  await searchFor(phone, "Couple Test Parent");
  childForm = await startChild();
  await childForm
    .getByRole("radio", { name: "Couple Test Parent and Another Partner" })
    .check();
  await childForm
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await childForm.getByRole("button", { name: "Already in the tree" }).tap();
  await childForm
    .getByPlaceholder("Search by name")
    .fill("Existing Child To Link");
  await childForm.getByRole("button", { name: /Existing Child To Link/ }).tap();
  await childForm.getByRole("button", { name: "Connect member" }).tap();
  await expect(childForm).toHaveCount(0);
  const parentsResponse = await page.request.get(
    "http://127.0.0.1:3002/api/persons/" + unlinked.id + "/parents",
  );
  expect((await parentsResponse.json()).map((p) => p.full_name).sort()).toEqual(
    ["Another Partner", "Couple Test Parent"],
  );
  await addFixture(anchorName, { type: "child", person_id: heads[0].id });
  await searchFor(phone, "A youngest");
  childForm = await startChild();
  await childForm
    .getByRole("button", { name: "Add a new person as the other parent" })
    .tap();
  const otherForm = phone.getByRole("dialog", { name: "Add the other parent" });
  await otherForm
    .getByLabel("First name")
    .fill("New Parent With No Prior Link");
  await otherForm.getByLabel("Gender").selectOption("Unknown");
  await otherForm
    .getByRole("button", { name: "Use these details", exact: true })
    .tap();
  expect(
    (
      await (
        await page.request.get(
          "http://127.0.0.1:3002/api/search?q=New%20Parent%20With%20No%20Prior%20Link",
        )
      ).json()
    ).total,
  ).toBe(0);
  await expect(childForm.locator(".parent-summary")).toContainText(
    "New Parent With No Prior Link",
  );
  await childForm.getByRole("button", { name: "Close dialog" }).tap();
  expect(
    (
      await (
        await page.request.get(
          "http://127.0.0.1:3002/api/search?q=New%20Parent%20With%20No%20Prior%20Link",
        )
      ).json()
    ).total,
  ).toBe(0);
  childForm = await startChild();
  await childForm
    .getByRole("button", { name: "Add a new person as the other parent" })
    .tap();
  await otherForm
    .getByLabel("First name")
    .fill("New Parent With No Prior Link");
  await otherForm.getByLabel("Gender").selectOption("Unknown");
  await otherForm.getByRole("button", { name: "Use these details" }).tap();
  await childForm
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await childForm.getByLabel("First name").fill("Child With New Parent");
  await childForm.getByLabel("Gender").selectOption("Unknown");
  await childForm
    .getByRole("button", { name: "Add family member", exact: true })
    .tap();
  await expect(
    phone
      .locator(".parent-row")
      .filter({ hasText: "New Parent With No Prior Link" }),
  ).toBeVisible();
  for (const [width, height] of [
    [320, 720],
    [390, 844],
    [768, 1024],
    [1024, 650],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await searchFor(page, anchorName);
    for (const style of ["outline", "generations"]) {
      await switchTree(page, style);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(
        page.getByRole("button", { name: "See their details" }),
      ).toBeVisible();
    }
  }
  await searchFor(phone, "Couple Test Partner");
  await expect(phone.locator(".family-path")).toContainText(
    "Couple Test Partner (partner)",
  );
  await expect(
    phone.locator(".family-couple").filter({ hasText: "Couple Test Partner" }),
  ).toBeVisible();
  await addFixture("Unlinked Root Test");
  await searchFor(phone, "Unlinked Root Test");
  await expect(
    phone
      .locator(".hierarchy-view")
      .getByRole("button", { name: "View Unlinked Root Test", exact: true }),
  ).toBeVisible();
  await phone.getByRole("button", { name: "Back to clan heads" }).tap();
  await expect(phone.locator(".person-detail h2")).toHaveText("Pinosian");
  for (let i = 1; i <= 13; i++)
    await addFixture("Later sibling " + i, {
      type: "child",
      person_id: older.id,
    });
  await searchFor(phone, "Later sibling 13");
  await expect(
    phone
      .locator(".hierarchy-view")
      .getByRole("button", { name: "View Later sibling 13", exact: true }),
  ).toBeVisible();
  await expect(
    phone
      .locator(".hierarchy-view")
      .getByRole("button", { name: "Previous children", exact: true })
      .first(),
  ).toBeEnabled();
  await phone.evaluate(() => {
    document.body.style.zoom = "2";
  });
  await expect(
    phone.getByRole("button", { name: "See their details" }),
  ).toBeVisible();
  expect(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await phone.evaluate(() => {
    document.body.style.zoom = "";
  });
  for (let i = 1; i <= 2; i++)
    await addFixture("Additional Clan " + i, {
      type: "child",
      person_id: heads[0].id,
    });
  await phone.reload();
  const clanPicker = phone.getByRole("region", { name: "Choose your clan" });
  await expect(clanPicker.getByRole("button")).toHaveCount(7);
  const clanButtons = await clanPicker.getByRole("button").allTextContents();
  for (const label of clanButtons.slice(1)) {
    await clanPicker
      .getByRole("button", { name: label.trim(), exact: true })
      .tap();
    await expect(phone.locator(".active-clan")).toHaveText(
      label.trim() + " clan",
    );
    await expect(
      phone
        .locator(".hierarchy-view")
        .getByRole("button", { name: "View " + label.trim(), exact: true })
        .first(),
    ).toBeVisible();
  }
  await clanPicker
    .getByRole("button", { name: "Additional Clan 1", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "Additional Clan 1",
  );
  await expect(
    phone
      .locator(".person-detail")
      .getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await phone
    .locator(".person-detail")
    .getByRole("button", {
      name: "Add a child of Additional Clan 1",
      exact: true,
    })
    .tap();
  const clanChild = phone.getByRole("dialog", {
    name: "Add a child",
    exact: true,
  });
  await expect(clanChild).toContainText("The other parent stays unrecorded");
  await expect(clanChild.getByRole("radio")).toHaveCount(0);
  await clanChild
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await clanChild.getByLabel("First name").fill("First Known Parent");
  await clanChild.getByLabel("Gender").selectOption("Unknown");
  await clanChild
    .getByRole("button", { name: "Add family member", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "First Known Parent",
  );
  await expect(phone.locator(".parent-row")).toHaveCount(1);
  const next = await startChild();
  await next.getByRole("radio", { name: /Other parent unknown/ }).check();
  await next
    .getByRole("button", { name: "Confirm parents and continue" })
    .tap();
  await next.getByLabel("First name").fill("Next Known Generation");
  await next.getByLabel("Gender").selectOption("Unknown");
  await next
    .getByRole("button", { name: "Add family member", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText(
    "Next Known Generation",
  );
  await phone.getByLabel("Search family members").fill("Another Partner");
  await expect(phone.locator(".no-results")).toBeVisible();
  await phone.getByLabel("Search all clans").check();
  await expect(
    phone.locator(".member-card").filter({ hasText: "Another Partner" }),
  ).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await phone.setViewportSize({ width, height: 840 });
    expect(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await phone.setViewportSize({ width: 390, height: 844 });
  await addFixture("Batch Existing Child");
  await searchFor(phone, "First Known Parent");
  await phone
    .locator(".relative-actions")
    .getByRole("button", { name: "Enter several children" })
    .tap();
  const batch = phone.getByRole("dialog", { name: "Enter several children" });
  async function completeBatchDetails() {
    await batch
      .getByRole("button", { name: "Review child details", exact: true })
      .tap();
    await expect(
      batch.getByRole("heading", { name: /^Child 1 of / }),
    ).toBeVisible();
    for (;;) {
      const gender = batch.getByLabel("Gender (required)", { exact: true });
      if (await gender.isVisible()) await gender.selectOption("Unknown");
      const next = batch.getByRole("button", {
        name: "Next child",
        exact: true,
      });
      if (!(await next.isVisible())) break;
      await next.tap();
    }
    await batch.getByRole("button", { name: "Save family", exact: true }).tap();
  }

  await batch
    .getByRole("textbox", { name: "Parents", exact: true })
    .fill("First Known Parent\nFirst Bulk Partner");
  await batch
    .getByRole("textbox", { name: "Children", exact: true })
    .fill("Batch Existing Child\n\n  New Bulk Child  ");
  await expect(batch.getByRole("status")).toHaveText("2 children detected");
  await batch.getByRole("button", { name: "Review family" }).focus();
  await phone.keyboard.press("Enter");
  const match = batch
    .getByRole("group", { name: /Child 1/ })
    .getByRole("combobox");
  await expect(
    batch.getByRole("button", { name: "Review child details" }),
  ).toBeDisabled();
  await match.selectOption({ label: "Batch Existing Child" });
  await batch.getByRole("button", { name: "Review child details" }).tap();
  await expect(
    batch.getByRole("heading", { name: "Child 1 of 2 · Batch Existing Child" }),
  ).toBeVisible();
  await expect(
    batch.getByLabel("Gender (required)", { exact: true }),
  ).toHaveCount(0);
  await batch.getByRole("button", { name: "Next child", exact: true }).tap();
  await expect(
    batch.getByRole("heading", { name: "Child 2 of 2 · New Bulk Child" }),
  ).toBeVisible();
  await batch.getByRole("button", { name: "Save family", exact: true }).tap();
  await expect(
    batch.getByLabel("Gender (required)", { exact: true }),
  ).toHaveValue("");
  await batch
    .getByLabel("Gender (required)", { exact: true })
    .selectOption("Female");
  await batch
    .getByLabel("Birth date (optional)", { exact: true })
    .fill("2000-02-29");
  await batch
    .getByLabel("Living status", { exact: true })
    .selectOption("Living");
  await batch
    .getByText("Birthplace, current location, and notes (optional)", {
      exact: true,
    })
    .tap();
  await batch.getByLabel("Birthplace", { exact: true }).fill("Test birthplace");
  await batch
    .getByLabel("Current location", { exact: true })
    .fill("Test location");
  await batch.getByLabel("Notes", { exact: true }).fill("Test family notes");
  await batch
    .getByRole("button", { name: "Previous child", exact: true })
    .tap();
  await batch.getByRole("button", { name: "Next child", exact: true }).tap();
  await expect(
    batch.getByLabel("Gender (required)", { exact: true }),
  ).toHaveValue("Female");
  await batch.getByRole("button", { name: "Save family", exact: true }).tap();
  await expect(batch).toContainText("1 added · 1 linked · 0 already recorded");
  const newChildSearch = await page.request.get(
    "http://127.0.0.1:3002/api/search?q=New%20Bulk%20Child",
  );
  const savedDetails = (await newChildSearch.json()).items[0];
  expect(savedDetails).toMatchObject({
    gender: "Female",
    birth_date: "2000-02-29",
    life_status: "Living",
    birth_place: "Test birthplace",
    current_location: "Test location",
    notes: "Test family notes",
  });
  await expect(batch.getByLabel("Child to continue with")).toContainText(
    "Batch Existing Child",
  );
  await expect(batch.getByLabel("Child to continue with")).toContainText(
    "New Bulk Child",
  );
  await expect(
    batch.getByRole("button", { name: "Continue with this child" }),
  ).toBeDisabled();
  await batch
    .getByRole("button", { name: "Keep First Known Parent as a parent" })
    .tap();
  await expect(
    batch.getByRole("textbox", { name: "Parents", exact: true }),
  ).toHaveValue("First Known Parent");
  await expect(
    batch.getByRole("textbox", { name: "Children", exact: true }),
  ).toHaveValue("");
  await batch
    .getByRole("textbox", { name: "Parents", exact: true })
    .fill("First Known Parent\nSecond Bulk Partner");
  await batch
    .getByRole("textbox", { name: "Children", exact: true })
    .fill("First Child From Second Pair\nAnother Bulk Child");
  await batch.getByRole("button", { name: "Review family" }).tap();
  await completeBatchDetails();
  await expect(batch).toContainText(
    "Saved for First Known Parent and Second Bulk Partner",
  );
  await batch
    .getByLabel("Child to continue with")
    .selectOption({ label: "2. Another Bulk Child" });
  await batch.getByRole("button", { name: "Continue with this child" }).tap();
  await expect(
    batch.getByRole("textbox", { name: "Parents", exact: true }),
  ).toHaveValue("Another Bulk Child");
  await expect(
    batch.getByRole("textbox", { name: "Children", exact: true }),
  ).toHaveValue("");
  await batch
    .getByRole("textbox", { name: "Parents", exact: true })
    .fill("Another Bulk Child\nNext Bulk Partner");
  await batch
    .getByRole("textbox", { name: "Children", exact: true })
    .fill("Next Bulk Descendant");
  await batch.getByRole("button", { name: "Review family" }).tap();
  await completeBatchDetails();
  await expect(batch).toContainText(
    "Saved for Another Bulk Child and Next Bulk Partner",
  );
  await batch.getByRole("button", { name: "Back to sibling list" }).tap();
  await expect(batch).toContainText(
    "Saved for First Known Parent and Second Bulk Partner",
  );
  await expect(
    batch.getByRole("option", {
      name: "2. Another Bulk Child · Family saved",
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    batch.getByRole("option", {
      name: "1. First Child From Second Pair",
      exact: true,
    }),
  ).toHaveCount(1);
  await batch
    .getByLabel("Child to continue with")
    .selectOption({ label: "1. First Child From Second Pair" });
  await batch.getByRole("button", { name: "Continue with this child" }).tap();
  await expect(
    batch.getByRole("textbox", { name: "Parents", exact: true }),
  ).toHaveValue("First Child From Second Pair");
  await expect(
    batch.getByRole("textbox", { name: "Children", exact: true }),
  ).toHaveValue("");
  await batch.getByLabel("Other parent unrecorded").check();
  await batch
    .getByRole("textbox", { name: "Children", exact: true })
    .fill("Sibling Bulk Descendant");
  await batch.getByRole("button", { name: "Review family" }).tap();
  await completeBatchDetails();
  await expect(batch).toContainText("Saved for First Child From Second Pair");
  await expect(
    batch.getByRole("button", { name: "Back to sibling list" }),
  ).toBeVisible();
  await batch.getByRole("button", { name: "Back to sibling list" }).tap();
  await expect(
    batch.getByRole("option", {
      name: "1. First Child From Second Pair · Family saved",
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    batch.getByRole("option", {
      name: "2. Another Bulk Child · Family saved",
      exact: true,
    }),
  ).toHaveCount(1);
  await batch
    .getByLabel("Child to continue with")
    .selectOption({ label: "2. Another Bulk Child · Family saved" });
  await expect(
    batch.getByRole("button", { name: "Continue with this child" }),
  ).toBeEnabled();
  await batch.getByRole("button", { name: "View family group" }).tap();
  await expect(
    phone
      .locator(".person-detail .family-card")
      .filter({ hasText: "Second Bulk Partner" }),
  ).toContainText("First Child From Second Pair");
  const secondPair = phone
    .locator(".person-detail .family-card")
    .filter({ hasText: "Second Bulk Partner" });
  await secondPair
    .getByRole("button", { name: "Enter several children", exact: true })
    .tap();
  await batch
    .getByLabel("Children", { exact: true })
    .fill(
      "First Child From Second Pair\nanother  bulk child\nBrand New Sibling",
    );
  await batch.getByRole("button", { name: "Review family" }).tap();
  await expect(batch.locator(".duplicate-child")).toHaveCount(2);
  await expect(
    batch.getByRole("button", { name: "Review child details" }),
  ).toBeDisabled();
  await batch
    .getByRole("button", { name: "Remove child 2 from this batch" })
    .tap();
  const existingChild = batch.getByRole("group", {
    name: /Child 1 · First Child From Second Pair/,
  });
  await existingChild
    .getByRole("button", { name: "Update existing name" })
    .tap();
  await existingChild
    .getByLabel("Given name", { exact: true })
    .fill("Corrected");
  await completeBatchDetails();
  await expect(batch).toContainText(
    "1 added · 0 linked · 0 already recorded · 1 name updated",
  );
  await batch.getByRole("button", { name: "View family group" }).tap();
  await expect(secondPair).toContainText("Corrected Child From Second Pair");
  await expect(secondPair).toContainText("Another Bulk Child");
  await expect(secondPair).toContainText("Brand New Sibling");
  await searchFor(phone, "Additional Clan 1");
  await phone
    .locator(".relative-actions")
    .getByRole("button", { name: "Enter several children" })
    .tap();
  await expect(
    batch.getByRole("textbox", { name: "Parents", exact: true }),
  ).not.toBeEditable();
  await expect(
    batch.getByRole("textbox", { name: "Parents", exact: true }),
  ).toHaveValue("Additional Clan 1");
  await batch.getByRole("button", { name: "Close dialog" }).tap();
  expect(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  // Narrow layouts should wrap content, without clipping or colliding controls.
  async function expectContained(container, controls) {
    await expect(container).toBeVisible();
    const layout = await container.evaluate((root, selector) => {
      const panel = root.getBoundingClientRect();
      const boxes = Array.from(root.querySelectorAll(selector))
        .filter((el) => el.checkVisibility())
        .map((el) => el.getBoundingClientRect());
      return {
        overflow: root.scrollWidth > root.clientWidth + 1,
        clipped: boxes.some(
          (box) => box.left < panel.left - 1 || box.right > panel.right + 1,
        ),
        overlap: boxes.some((a, i) =>
          boxes
            .slice(i + 1)
            .some(
              (b) =>
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
            ),
        ),
      };
    }, controls);
    expect(layout).toEqual({ overflow: false, clipped: false, overlap: false });
  }
  await phone.setViewportSize({ width: 320, height: 570 });
  const clanGrid = phone.locator(".clan-options");
  await expectContained(clanGrid, "button");
  const rows = await clanGrid
    .getByRole("button")
    .evaluateAll(
      (nodes) =>
        new Set(
          nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
        ).size,
    );
  expect(rows).toBe(4);
  const heights = await clanGrid
    .getByRole("button")
    .evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
    );
  expect(new Set(heights).size).toBe(1);
  const treeTools = phone.locator(".tree-tools");
  await expectContained(treeTools, "button");
  const toolHeights = await treeTools
    .getByRole("button")
    .evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
    );
  expect(new Set(toolHeights).size).toBe(1);
  await expectContained(phone.locator(".relative-actions"), "button");
  await phone
    .locator(".relative-actions")
    .getByRole("button", { name: "Enter several children" })
    .tap();
  await batch
    .getByLabel("Children", { exact: true })
    .fill("Example " + "LongSurname".repeat(8));
  await batch.getByRole("button", { name: "Review family" }).tap();
  await expect(
    batch.getByRole("heading", { name: "Confirm this family" }),
  ).toBeVisible();
  await expectContained(batch, "button,input,select");
  await batch.getByRole("button", { name: "Close dialog" }).tap();
  await phone.setViewportSize({ width: 667, height: 375 });
  await phone.getByRole("button", { name: "Full screen", exact: true }).tap();
  const wideTree = phone.getByRole("dialog", {
    name: "Family tree",
    exact: true,
  });
  await expectContained(wideTree.locator(".modal-head"), "button");
  await expectContained(wideTree.locator(".visual-tree-bar"), "button");
  await expect(wideTree.locator(".visual-tree-footer")).toContainText(
    "Parent and child",
  );
  expect(
    (await wideTree.locator(".hierarchy-canvas").boundingBox()).height,
  ).toBeGreaterThan(120);
  await wideTree
    .getByRole("button", { name: "Exit full screen", exact: true })
    .tap();
  await phone.setViewportSize({ width: 900, height: 780 });
  await expect(phone.locator(".explorer")).toHaveCSS(
    "flex-direction",
    "column",
  );
  await expectContained(phone.locator(".toolbar"), "button,input");
  await phone.setViewportSize({ width: 320, height: 700 });
  await phone
    .getByRole("button", { name: "Back to clan heads", exact: true })
    .tap();
  await expect(phone.locator(".person-detail h2")).toHaveText("Pinosian");
  await switchTree(phone, "generations");
  const foundingPair = phone
    .locator(".hierarchy-canvas .hierarchy-person-pair")
    .first();
  await expect(foundingPair.getByRole("button")).toHaveCount(2);
  const canvas = await phone.locator(".hierarchy-canvas").boundingBox();
  const pair = await foundingPair.boundingBox();
  expect(pair.x).toBeGreaterThanOrEqual(canvas.x);
  expect(pair.x + pair.width).toBeLessThanOrEqual(canvas.x + canvas.width);

  // An unattended foreground tab must stop spending database compute.
  await page.clock.install();
  let revisionRequests = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/revision")) revisionRequests++;
  });
  await page.clock.fastForward(121000);
  await page.clock.fastForward(20000);
  expect(revisionRequests).toBe(0);
  await switchTree(page, "outline");
  await page.getByRole("button", { name: "Visual tree", exact: true }).click();
  await expect.poll(() => revisionRequests).toBeGreaterThan(0);
  console.log(
    "PASS: clan logo, seeded editable heads, unrestricted edits, optional fields, required gender, separate-browser automatic sync, reload persistence, mobile layout and zoom; anchored generations, simple tree, saved sibling ordering, and mobile ordering dialog.",
  );
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  const timeout = setTimeout(() => process.exit(process.exitCode || 0), 5000);
  timeout.unref();
  await browser?.close();
  vite.httpServer?.closeAllConnections();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await vite.close();
  await db.close();
}
