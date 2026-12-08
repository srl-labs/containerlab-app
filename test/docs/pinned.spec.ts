import { expect, test, type Page } from "@playwright/test";

/**
 * Scrolls until the text sits where the reader is: just above the line the diagram follows, at
 * 40 % of what the header, and a drawer when one is open, leave of the window.
 */
async function readAt(page: Page, text: string): Promise<void> {
  await page.evaluate((needle) => {
    const section = document.querySelector<HTMLElement>("clab-pinned")!;
    const block = [...section.querySelectorAll(":is(p, li, h2, h3, .highlight)")].find((element) => !element.closest(".clab-pin-rail") && element.textContent?.includes(needle));
    if (!block) throw new Error(`No text in the pinned section has "${needle}"`);
    const header = document.querySelector(".md-header")!.getBoundingClientRect().bottom;
    const drawer = section.dataset.drawer === "open" ? section.querySelector(".clab-pin-stack")!.getBoundingClientRect().height : 0;
    const line = header + (window.innerHeight - drawer - header) * 0.4;
    window.scrollTo({ top: block.getBoundingClientRect().top + window.scrollY - line + 4, behavior: "instant" });
  }, text);
}

/** Opens the page; with attributes, as if its fence had asked for another way to pin the diagram. */
async function openPinned(page: Page, attributes?: string): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.unroute("**/viewer/pinned/");
  if (attributes !== undefined) {
    await page.route("**/viewer/pinned/", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('<clab-pinned side="right"', `<clab-pinned ${attributes}`) });
    });
  }
  await page.goto("viewer/pinned/");
  await expect(page.locator("clab-pinned clab-topology")).toHaveAttribute("data-loaded", "true");
  return errors;
}

test("a pinned diagram stays beside the text and shows the nodes the text is about", async ({ page }) => {
  const errors = await openPinned(page);
  const section = page.locator("clab-pinned");
  const panel = section.locator(".clab-pin-panel");
  const viewer = section.frameLocator("iframe");
  const node = (id: string) => viewer.locator(`.react-flow__node[data-id="${id}"] .topology-node`);
  await expect(section).toHaveAttribute("data-layout", "side");
  // The panel has the title of the diagram, which brings no frame of its own.
  await expect(section.locator(".clab-pin-names")).toHaveText("Leaf–spine fabric");
  await expect(section.locator(".clab-toolbar, .clab-component-heading, .clab-component-footer")).toHaveCount(3);
  for (const part of await section.locator(".clab-toolbar, .clab-component-heading, .clab-component-footer").all()) await expect(part).toBeHidden();
  // The text and the diagram share the row, and the page outline makes room in the margin.
  const text = (await section.locator("h2").boundingBox())!;
  expect((await panel.boundingBox())!.x).toBeGreaterThan(text.x + text.width);
  await expect(page.locator("html")).toHaveAttribute("data-clab-pinned", "right");
  const outline = page.locator(".md-sidebar--secondary");
  await expect(outline).toHaveAttribute("data-clab-sidebar", /above|below/);
  await expect(outline.getByRole("link", { name: "Walk the fabric" })).toBeVisible();

  await readAt(page, "connect to every leaf");
  await expect(section.locator(".clab-pin-names")).toHaveText("spine1, spine2");
  await expect(panel).toBeInViewport({ ratio: 1 });
  // With the diagram in its place, the outline goes on below it and is all on screen there.
  await expect(outline).toHaveAttribute("data-clab-sidebar", "below");
  const placed = (await panel.boundingBox())!;
  const moved = (await outline.locator(".md-sidebar__scrollwrap").boundingBox())!;
  expect(moved.y).toBeGreaterThan(placed.y + placed.height);
  expect(moved.y + moved.height).toBeLessThanOrEqual(1000);
  await expect(outline.getByRole("link", { name: "Walk the fabric" })).toBeInViewport({ ratio: 1 });
  await expect(node("spine1")).toHaveCSS("opacity", "1");
  await expect(node("leaf1")).toHaveCSS("opacity", "0.3");
  // Text that names no node keeps the nodes of the text above it, and a heading lets go of them.
  await readAt(page, "Both spines are the");
  await expect(section.locator(".clab-pin-names")).toHaveText("spine1, spine2");
  await readAt(page, "The leaves");
  await expect(section.locator(".clab-pin-names")).toHaveText("Leaf–spine fabric");
  await expect(node("leaf1")).toHaveCSS("opacity", "1");
  // A list item is a text of its own, and so is a code block that has a node name as its title.
  await readAt(page, "connects client2");
  await expect(section.locator(".clab-pin-names")).toHaveText("leaf2, client2");
  await readAt(page, "ethernet-1/49");
  await expect(section.locator(".clab-pin-names")).toHaveText("leaf1");
  // Nodes along a path show the links between them, and no other link of theirs.
  await readAt(page, "A packet from client1 to client3");
  await expect(section.locator(".clab-pin-names")).toHaveText("client1, leaf1, spine1 +2");
  await expect(node("spine2")).toHaveCSS("opacity", "0.3");
  const lit = async (from: string, to: string) => viewer.locator(`.react-flow__edge[aria-label="Edge from ${from} to ${to}"] .react-flow__edge-path`).evaluate((path) => getComputedStyle(path).opacity);
  expect(await lit("spine1", "leaf1")).toBe("1");
  expect(Number(await lit("spine2", "leaf1"))).toBeLessThan(0.5);

  // Follow text turns the highlighting off and on.
  await section.getByRole("button", { name: "Follow text" }).click();
  await expect(section.getByRole("button", { name: "Follow text" })).toHaveAttribute("aria-pressed", "false");
  await expect(section.locator(".clab-pin-names")).toHaveText("Leaf–spine fabric");
  await expect(node("spine2")).toHaveCSS("opacity", "1");
  await section.getByRole("button", { name: "Follow text" }).click();
  await expect(section.locator(".clab-pin-names")).toHaveText("client1, leaf1, spine1 +2");

  // After the section the diagram is gone and the outline is back.
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(panel).not.toBeInViewport();
  await expect(page.locator("html")).not.toHaveAttribute("data-clab-pinned");
  await expect(outline).not.toHaveAttribute("data-clab-sidebar");
  await expect(outline).toHaveCSS("transform", "none");
  await expect(outline.getByRole("link", { name: "Walk the fabric" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a node is picked from the text or the diagram and stays picked while the page scrolls", async ({ page }) => {
  const errors = await openPinned(page);
  const section = page.locator("clab-pinned");
  const viewer = section.frameLocator("iframe");
  const names = section.locator(".clab-pin-names");
  const status = section.locator(".clab-pin-status");
  // The node names are marked from the start: the fence tells them to the page.
  await expect(section.locator(".clab-node-ref")).toHaveCount(13);
  await readAt(page, "connect to every leaf");
  await expect(names).toHaveText("spine1, spine2");
  const leaf3 = section.getByRole("button", { name: "leaf3", exact: true }).first();
  await leaf3.click();
  await expect(names).toHaveText("leaf3");
  await expect(status).toHaveAttribute("data-state", "picked");
  await expect(leaf3).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.locator('.react-flow__node[data-id="spine1"] .topology-node')).toHaveCSS("opacity", "0.3");
  await readAt(page, "connects client2");
  await expect(names).toHaveText("leaf3");
  // The keyboard lets go of it again.
  await leaf3.press("Enter");
  await expect(names).toHaveText("leaf2, client2");
  await expect(leaf3).toHaveAttribute("aria-pressed", "false");

  // A node selected in the diagram is picked too, and its names in the text show it.
  await viewer.locator('.react-flow__node[data-id="spine2"]').click();
  await expect(names).toHaveText("spine2");
  await expect(section.locator('.clab-node-ref[aria-pressed="true"]')).toHaveText(["spine2"]);
  await section.getByRole("button", { name: "Clear the selection" }).click();
  await expect(names).toHaveText("leaf2, client2");
  await expect(section.locator('.clab-node-ref[aria-pressed="true"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the reader resizes and hides a pinned diagram, and the browser remembers it", async ({ page }) => {
  const errors = await openPinned(page);
  const section = page.locator("clab-pinned");
  const panel = section.locator(".clab-pin-panel");
  const separator = section.getByRole("separator", { name: "Diagram width" });
  await readAt(page, "connect to every leaf");
  const automatic = (await panel.boundingBox())!.width;
  // The edge that faces the text is dragged, or moved with the arrow keys.
  const edge = (await separator.boundingBox())!;
  await page.mouse.move(edge.x + 2, edge.y + 120);
  await page.mouse.down();
  await page.mouse.move(edge.x - 98, edge.y + 130, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(automatic + 100, -1);
  await separator.press("ArrowRight");
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(automatic + 76, -1);
  await page.reload();
  await expect(section.locator("clab-topology")).toHaveAttribute("data-loaded", "true");
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(automatic + 76, -1);
  await separator.press("Home");
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(automatic, -1);

  // Hidden, the diagram leaves its handle at the edge of the window and the text gets its room back.
  await readAt(page, "connect to every leaf");
  const narrowed = (await section.locator("h3").first().boundingBox())!.width;
  await section.getByRole("button", { name: "Hide the diagram" }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute("data-clab-pinned");
  await expect(page.locator(".md-sidebar--secondary")).not.toHaveAttribute("data-clab-sidebar");
  await expect(page.locator(".md-sidebar--secondary")).toBeVisible();
  expect((await section.locator("h3").first().boundingBox())!.width).toBeGreaterThan(narrowed);
  await page.reload();
  await expect(section).toHaveAttribute("data-collapsed", "");
  await readAt(page, "connect to every leaf");
  // A node name brings the diagram back, with its node.
  await section.getByRole("button", { name: "spine1", exact: true }).first().click();
  await expect(panel).toBeVisible();
  await expect(section.locator("clab-topology")).toHaveAttribute("data-loaded", "true");
  await expect(section.locator(".clab-pin-names")).toHaveText("spine1");
  expect(errors).toEqual([]);
});

test("the reader drags the diagram anywhere over the page, enlarges it, and puts it back", async ({ page }) => {
  const errors = await openPinned(page);
  const section = page.locator("clab-pinned");
  const stack = section.locator(".clab-pin-stack");
  const heading = section.locator("h3").first();
  const back = section.getByRole("button", { name: "Put the diagram back beside the text" });
  await readAt(page, "connect to every leaf");
  const narrowed = (await heading.boundingBox())!.width;
  const docked = (await stack.boundingBox())!;
  await expect(back).toBeHidden();
  // The bar of the panel is its grip: the diagram floats where it is dropped.
  const grip = (await section.locator(".clab-pin-names").boundingBox())!;
  await page.mouse.move(grip.x + 10, grip.y + 6);
  await page.mouse.down();
  await page.mouse.move(grip.x - 290, grip.y + 206, { steps: 8 });
  await page.mouse.up();
  await expect(section).toHaveAttribute("data-layout", "float");
  const dropped = (await stack.boundingBox())!;
  expect(Math.abs(dropped.x - (docked.x - 300))).toBeLessThan(3);
  expect(Math.abs(dropped.y - (docked.y + 200))).toBeLessThan(3);
  // The text has the room back that it gave, and the outline of the page is where it was.
  expect((await heading.boundingBox())!.width).toBeGreaterThan(narrowed + 50);
  await expect(page.locator("html")).not.toHaveAttribute("data-clab-pinned");
  await expect(page.locator(".md-sidebar--secondary")).not.toHaveAttribute("data-clab-sidebar");
  // It stays there while the page scrolls, follows the text, and is remembered for the visit.
  await readAt(page, "connects client2");
  await expect(section.locator(".clab-pin-names")).toHaveText("leaf2, client2");
  expect((await stack.boundingBox())!.y).toBeCloseTo(dropped.y, 0);
  await page.reload();
  await expect(section.locator("clab-topology")).toHaveAttribute("data-loaded", "true");
  await expect(section).toHaveAttribute("data-layout", "float");
  await readAt(page, "connect to every leaf");
  expect((await stack.boundingBox())!.x).toBeCloseTo(dropped.x, 0);
  expect((await stack.boundingBox())!.y).toBeCloseTo(dropped.y, 0);

  // The large view lies over the page, its header included, and closes from the keyboard.
  const enlarge = section.getByRole("button", { name: "Enlarge the diagram" });
  await enlarge.click();
  await expect(section).toHaveAttribute("data-expanded", "");
  const large = (await stack.boundingBox())!;
  expect(large.width).toBeGreaterThan(1440 * 0.88);
  expect(large.height).toBeGreaterThan(1000 * 0.9);
  await expect(section.locator(".clab-pin-bar")).toBeInViewport({ ratio: 1 });
  expect(await section.locator(".clab-pin-names").evaluate((name) => name.contains(document.elementFromPoint(name.getBoundingClientRect().x + 4, name.getBoundingClientRect().y + 4)))).toBe(true);
  await expect(section.frameLocator("iframe").locator(".react-flow__node-topology-node")).toHaveCount(8);
  await expect(section.frameLocator("iframe").locator('.react-flow__node[data-id="client3"]')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(section).not.toHaveAttribute("data-expanded");
  expect((await stack.boundingBox())!.width).toBeCloseTo(dropped.width, 0);
  await enlarge.click();
  await section.getByRole("button", { name: "Back to the small diagram" }).click();
  await expect(section).not.toHaveAttribute("data-expanded");

  // Back beside the text, the text gives the room again.
  await back.click();
  await expect(section).toHaveAttribute("data-layout", "side");
  await expect(back).toBeHidden();
  await expect.poll(async () => (await heading.boundingBox())!.width).toBeCloseTo(narrowed, 0);
  await expect(page.locator(".md-sidebar--secondary")).toHaveAttribute("data-clab-sidebar", /above|below/);
  await page.reload();
  await expect(section).toHaveAttribute("data-layout", "side");
  expect(errors).toEqual([]);
});

test("a page floats the diagram in a corner, or pins it on the left where the navigation makes room", async ({ page }) => {
  const section = page.locator("clab-pinned");
  const stack = section.locator(".clab-pin-stack");
  const errors = await openPinned(page, 'side="right" placement="float" anchor="top"');
  await expect(section).toHaveAttribute("data-layout", "float");
  await readAt(page, "connect to every leaf");
  // In the top corner on its side, below the header, and over a page that keeps all of its width.
  const corner = (await stack.boundingBox())!;
  const header = (await page.locator(".md-header").boundingBox())!;
  expect(corner.y).toBeCloseTo(header.y + header.height + 16, 0);
  expect(header.x + header.width - corner.x - corner.width).toBeCloseTo(16, 0);
  await expect(section).toHaveCSS("padding-right", "0px");
  await expect(page.locator(".md-sidebar--secondary")).not.toHaveAttribute("data-clab-sidebar");
  await expect(section.locator(".clab-pin-names")).toHaveText("spine1, spine2");
  // It has no side of the text to go back to, and leaves the page with its section.
  await expect(section.getByRole("button", { name: "Put the diagram back beside the text" })).toBeHidden();
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(stack).toBeHidden();

  errors.push(...await openPinned(page, 'side="left"'));
  await expect(section).toHaveAttribute("data-layout", "side");
  await readAt(page, "connect to every leaf");
  const text = (await section.locator("h3").first().boundingBox())!;
  const panel = (await section.locator(".clab-pin-panel").boundingBox())!;
  expect(panel.x + panel.width).toBeLessThan(text.x);
  // The navigation of the page is in that margin: it goes on below the diagram.
  const navigation = page.locator(".md-sidebar--primary");
  await expect(navigation).toHaveAttribute("data-clab-sidebar", "below");
  expect((await navigation.locator(".md-sidebar__scrollwrap").boundingBox())!.y).toBeGreaterThan(panel.y + panel.height);
  // It scrolls there: every page of the site can still be reached.
  const current = navigation.getByRole("link", { name: "Pinned diagrams" });
  await current.scrollIntoViewIfNeeded();
  await expect(current).toBeInViewport({ ratio: 1 });
  expect((await current.boundingBox())!.y).toBeGreaterThan(panel.y + panel.height);
  await expect(page.locator(".md-sidebar--secondary")).not.toHaveAttribute("data-clab-sidebar");
  expect(errors).toEqual([]);
});

test("on a narrow page a pinned diagram sits in the text and comes up from the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 860 });
  const errors = await openPinned(page);
  const section = page.locator("clab-pinned");
  const panel = section.locator(".clab-pin-panel");
  const open = section.getByRole("button", { name: "Topology", exact: true });
  await expect(section).toHaveAttribute("data-layout", "inline");
  await expect(page.locator("html")).not.toHaveAttribute("data-clab-pinned");
  // In the text, the diagram is as wide as the text and needs no button.
  await section.scrollIntoViewIfNeeded();
  await expect(open).toBeHidden();
  expect((await panel.boundingBox())!.width).toBeCloseTo((await section.boundingBox())!.width, 0);
  await readAt(page, "connects client2");
  await expect(panel).not.toBeInViewport();
  await open.click();
  await expect(section).toHaveAttribute("data-drawer", "open");
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(open).toBeHidden();
  const drawer = (await panel.boundingBox())!;
  expect(drawer.x).toBe(0);
  expect(Math.round(drawer.y + drawer.height)).toBe(860);
  // The page scrolls on behind the drawer, and the diagram follows the text above it.
  await readAt(page, "connects client3");
  await expect(section.locator(".clab-pin-names")).toHaveText("leaf3, client3");
  await expect(section).toHaveAttribute("data-drawer", "open");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(section).not.toHaveAttribute("data-drawer");
  await expect(open).toBeVisible();
  // A node name opens the drawer for its node, and the diagram returns to the text with the reader.
  await section.getByRole("button", { name: "client3", exact: true }).first().click();
  await expect(section).toHaveAttribute("data-drawer", "open");
  await expect(section.locator(".clab-pin-names")).toHaveText("client3");
  await section.getByRole("button", { name: "Close the diagram" }).click();
  await expect(section).not.toHaveAttribute("data-drawer");
  await open.click();
  await expect(section).toHaveAttribute("data-drawer", "open");
  // The large view fills the window of a phone, and gives it back to the drawer.
  await section.getByRole("button", { name: "Enlarge the diagram" }).click();
  await expect.poll(async () => (await section.locator("iframe").boundingBox())!.height).toBeGreaterThan(780);
  await section.getByRole("button", { name: "Back to the small diagram" }).click();
  await expect(section).toHaveAttribute("data-drawer", "open");
  await expect.poll(async () => (await section.locator("iframe").boundingBox())!.height).toBeLessThan(420);
  await page.evaluate(() => window.scrollTo({ top: document.querySelector("clab-pinned")!.getBoundingClientRect().top + window.scrollY - 80, behavior: "instant" }));
  await expect(section).not.toHaveAttribute("data-drawer");
  await expect(panel).toBeInViewport();
  expect((await panel.boundingBox())!.width).toBeCloseTo((await section.boundingBox())!.width, 0);
  expect(errors).toEqual([]);
});

test("a pinned diagram takes no room in the text while its script is on the way", async ({ page }) => {
  // The page as it is first painted: the script of the component has not arrived.
  await page.route("**/component.mjs", (route) => route.abort());
  await page.goto("viewer/pinned/");
  const topology = page.locator("clab-pinned > clab-topology");
  const heading = page.locator("clab-pinned").getByRole("heading", { name: "Walk the fabric" });
  // Wide enough for the diagram to stand beside the text: the text starts where it will stay.
  await expect(topology).toHaveCSS("max-height", "0px");
  expect((await topology.boundingBox())!.height).toBe(0);
  const settled = (await heading.boundingBox())!.y;
  // On a narrow page the diagram stays in the text, and so does its YAML until the diagram is drawn.
  await page.setViewportSize({ width: 420, height: 860 });
  await expect(topology).toHaveCSS("max-height", "none");
  await expect(topology.locator("pre.clab-source")).toBeVisible();
  // A script that never arrives gives the YAML its room back on a wide page too.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(topology.locator("pre.clab-source")).toBeVisible({ timeout: 8000 });
  expect((await heading.boundingBox())!.y).toBeGreaterThan(settled + 200);
});

test("a pinned section reads as an ordinary one without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("viewer/pinned/");
  const section = page.locator("clab-pinned");
  await expect(section.locator("pre.clab-source")).toContainText("name: fabric");
  await expect(section.getByRole("heading", { name: "The spines" })).toBeVisible();
  // The section ends where the page says so.
  await expect(section.getByRole("heading", { name: "Pin a fence" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pin a fence" })).toBeVisible();
  await context.close();
});
