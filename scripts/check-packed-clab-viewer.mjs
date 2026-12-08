import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { assertNoLocalPaths } from "./check-local-paths.mjs";
import { workspaceConfig, readJson } from "./workspace-config.mjs";

const root = path.resolve(import.meta.dirname, "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "clab-viewer-consumer-"));
const run = (command, args, cwd = temporary) => execFileSync(command, args, {
  cwd, stdio: "inherit", shell: process.platform === "win32"
});
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const yaml = "name: external\ntopology:\n  defaults:\n    kind: linux\n    image: alpine:3.23\n  nodes:\n    client: {}\n    server: {}\n  links:\n    - endpoints: [client:eth1, server:eth1]\n";
const runtime = { nodes: [{ name: "client", state: "exited", status: "Exited (0) 2 minutes ago" }, { name: "server", state: "running", ipv4Address: "172.20.20.3" }] };
const bridgedYaml = "name: bridged\ntopology:\n  nodes:\n    client: {kind: linux}\n    server: {kind: linux}\n    br1: {kind: bridge}\n  links:\n    - endpoints: [client:eth1, br1:eth1]\n    - endpoints: [server:eth1, br1:eth2]\n";
// A source written in Go: null for what it does not have, and nodes named by their containers.
const bridgedRuntime = { nodes: [{ name: "clab-bridged-client", state: "running", status: null, ipv4Address: null, ipv6Address: null, interfaces: null }, { name: "clab-bridged-server", state: "running" }] };
const linkRuntime = state => ({ nodes: ["client", "server"].map(name => ({ name, state: "running", interfaces: [{ name: "eth1", state: name === "client" ? state : "up" }] })) });
const annotatedYaml = fs.readFileSync(path.join(root, "docs/examples/packet-walk.clab.yml"), "utf8");
const annotations = fs.readFileSync(path.join(root, "docs/examples/packet-walk.clab.yml.annotations.json"), "utf8");
let browser;
let server;

try {
  const tarball = path.join(temporary, "clab-viewer.tgz");
  if (process.argv[2]) fs.copyFileSync(path.resolve(process.argv[2]), tarball);
  else run(pnpm, ["--filter", "@containerlab/clab-viewer", "pack", "--out", tarball], root);
  fs.writeFileSync(path.join(temporary, "package.json"), JSON.stringify({
    private: true,
    type: "module",
    dependencies: { "@containerlab/clab-viewer": "file:./clab-viewer.tgz" },
    devDependencies: { typescript: workspaceConfig.catalog.typescript }
  }));
  run(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org"]);
  const packageRoot = path.join(temporary, "node_modules/@containerlab/clab-viewer");
  assert.ok(!fs.realpathSync(packageRoot).startsWith(root + path.sep), "consumer must use the tarball, not workspace source");
  assertNoLocalPaths(packageRoot, root);
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  assert.equal(manifest.name, "@containerlab/clab-viewer");
  assert.equal(manifest.version, readJson("packages/clab-viewer/package.json").version);
  assert.equal(manifest.private, false);
  assert.equal(manifest.publishConfig.registry, "https://registry.npmjs.org");
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    assert.deepEqual(Object.keys(manifest[field] ?? {}), [], `viewer must have no ${field}`);
  }
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    for (const spec of Object.values(manifest[field] ?? {})) {
      assert.ok(!spec.startsWith("catalog:") && !spec.startsWith("workspace:"), "published versions must be portable");
    }
  }
  for (const target of Object.values(manifest.exports)) {
    for (const file of typeof target === "string" ? [target] : Object.values(target)) {
      assert.ok(fs.globSync(file, { cwd: packageRoot }).length, `missing export ${file}`);
    }
  }
  for (const dependency of ["@containerlab/clab-ui", "react", "react-dom", "monaco-editor", "maplibre-gl"]) {
    assert.ok(!fs.existsSync(path.join(temporary, "node_modules", dependency)), `unexpected installed dependency: ${dependency}`);
  }

  const require = createRequire(path.join(temporary, "package.json"));
  const staticRoot = path.dirname(require.resolve("@containerlab/clab-viewer/static/viewer.html"));
  for (const asset of ["viewer.html", "component.mjs", "component.css", "styles.css", "index.js", "index.d.ts", "types.d.ts"]) {
    assert.ok(fs.existsSync(path.join(staticRoot, asset)), `missing viewer asset ${asset}`);
  }
  fs.writeFileSync(path.join(temporary, "consumer.ts"), `
    import { mountViewer, type MountViewerOptions, type ViewerHandle, type ViewerNodeInfo, type ViewerOptions, type ViewerRuntime } from "@containerlab/clab-viewer";
    import "@containerlab/clab-viewer/styles.css";
    const options: ViewerOptions = { background: "lines", hoverCards: true, nodeDrag: true, onNodeSelect: id => { document.body.dataset.selected = id ?? ""; } };
    const input: MountViewerOptions = {
      yaml: ${JSON.stringify(yaml)}, theme: "light", viewerOptions: options,
      onReady: ({ nodes, links }) => {
        const node: ViewerNodeInfo = nodes[0];
        document.body.dataset.ready = String(nodes.length);
        document.body.dataset.links = String(links);
        document.body.dataset.first = node.id;
      }
    };
    const container = document.getElementById("viewer")!;
    let viewer: ViewerHandle = mountViewer(container, input);
    document.getElementById("dispose")!.onclick = () => viewer.unmount();
    document.getElementById("remount")!.onclick = () => { viewer = mountViewer(container, input); };
    const runtime: ViewerRuntime = ${JSON.stringify(runtime)};
    document.getElementById("live")!.onclick = () => viewer.setRuntime(runtime);
    document.getElementById("static")!.onclick = () => viewer.setRuntime();
    document.getElementById("spotlight")!.onclick = () => viewer.highlight(["client", "nobody"]);
    document.getElementById("everything")!.onclick = () => viewer.highlight();
    document.getElementById("undeployed")!.onclick = () => viewer.setRuntime(null);
    document.getElementById("refuse")!.onclick = () => {
      let refused = 0;
      for (let turn = 0; turn < 2; turn++) {
        try { viewer.setRuntime({ error: "the source is down" } as never); } catch { refused++; }
      }
      document.body.dataset.refused = String(refused);
    };
    document.getElementById("auto")!.onclick = () => {
      viewer.unmount();
      viewer = mountViewer(container, { ...input, runtime, viewerOptions: { ...options, layout: "auto" }, onReady: () => { document.body.dataset.layout = "auto"; } });
    };
    document.getElementById("annotations")!.onclick = () => {
      viewer.unmount();
      viewer = mountViewer(container, { ...input, yaml: ${JSON.stringify(annotatedYaml)}, annotations: ${JSON.stringify(annotations)} });
    };
  `);
  fs.writeFileSync(path.join(temporary, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2024", module: "ESNext", moduleResolution: "bundler",
      strict: true, skipLibCheck: false, types: [], noEmit: true,
      lib: ["ES2024", "DOM", "DOM.Iterable"]
    },
    include: ["consumer.ts"]
  }));
  const typescript = require("typescript/package.json");
  run(process.execPath, [path.resolve(path.dirname(require.resolve("typescript/package.json")), typescript.bin.tsc), "-p", "tsconfig.json"]);
  await build({
    absWorkingDir: temporary, entryPoints: ["consumer.ts"], bundle: true,
    platform: "browser", format: "esm", splitting: true, outdir: "public/app",
    loader: { ".woff": "file", ".woff2": "file", ".ttf": "file", ".svg": "file", ".png": "file" }
  });
  const publicRoot = path.join(temporary, "public");
  fs.cpSync(staticRoot, path.join(publicRoot, "nested/viewer"), { recursive: true });
  fs.writeFileSync(path.join(publicRoot, "index.html"), `<!doctype html><html><head>
    <link rel="stylesheet" href="/app/consumer.css"><style>#viewer { height: 500px; }</style>
    </head><body><button id="dispose">Dispose</button><button id="remount">Remount</button><button id="live">Live</button><button id="refuse">Refuse</button><button id="static">Static</button><button id="undeployed">Undeployed</button><button id="auto">Auto</button><button id="annotations">Annotations</button><button id="spotlight">Spotlight</button><button id="everything">Everything</button><div id="viewer"></div>
    <script type="module" src="/app/consumer.js"></script></body></html>`);
  fs.writeFileSync(path.join(publicRoot, "nested/index.html"), `<!doctype html><html><head>
    <link rel="stylesheet" href="./viewer/component.css"><script type="module" src="./viewer/component.mjs"></script>
    </head><body>
    <clab-topology id="first" title="First" view="split" theme="light" loading="eager"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="second" title="Second" theme="dark" loading="eager"><pre>${yaml.replaceAll("client", "other")}</pre></clab-topology>
    <clab-topology id="live" title="Live" layout="auto" inspector hover-cards node-drag loading="eager" runtime-src="./runtime.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="undeployed" title="Not deployed" inspector loading="eager" runtime-src="./undeployed.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="unusable" title="Unusable state" loading="eager" runtime-src="./unusable.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="bridged" title="Bridged" inspector loading="eager" runtime-src="./bridged.json" runtime-interval="1"><pre>${bridgedYaml}</pre></clab-topology>
    <clab-topology id="colored" title="Colored" loading="eager" style="--clab-edge: #8b7aa8"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="hanging" title="Hanging source" loading="eager" runtime-src="./hanging.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    <clab-topology id="source" title="Source only" view="yaml" loading="eager" runtime-src="./source.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    <div style="height: 6000px"></div>
    <clab-topology id="lazy" title="Out of view" runtime-src="./lazy.json" runtime-interval="1"><pre>${yaml}</pre></clab-topology>
    </body></html>`);
  fs.writeFileSync(path.join(publicRoot, "nested/pinned.html"), `<!doctype html><html><head>
    <link rel="stylesheet" href="./viewer/component.css"><script type="module" src="./viewer/component.mjs"></script>
    <style>body { margin: 0; } main { max-width: 640px; margin: 0 auto; padding: 0 24px; } p { margin: 0 0 60vh; }</style>
    </head><body><main><h1>Pinned</h1>
    <clab-pinned id="pinned">
    <clab-topology title="Pinned lab" loading="eager"><pre>${yaml}</pre></clab-topology>
    <p>Text about no node.</p>
    <p>The <code>client</code> asks.</p>
    <p>The <code>server</code> answers, and <code>nobody</code> else.</p>
    </clab-pinned>
    <p>After.</p></main></body></html>`);
  fs.writeFileSync(path.join(publicRoot, "nested/runtime.json"), JSON.stringify(runtime));
  fs.writeFileSync(path.join(publicRoot, "nested/bridged.json"), JSON.stringify(bridgedRuntime));
  // A source says that its lab is not deployed with null.
  fs.writeFileSync(path.join(publicRoot, "nested/undeployed.json"), "null");
  for (const name of ["source", "lazy"]) fs.writeFileSync(path.join(publicRoot, `nested/${name}.json`), JSON.stringify(linkRuntime("up")));
  // What "containerlab inspect" prints is not the state the viewer reads.
  fs.writeFileSync(path.join(publicRoot, "nested/unusable.json"), JSON.stringify({ external: [{ name: "clab-external-client", state: "running" }] }));
  const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const requests = {};
  server = createServer((request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      requests[pathname] = (requests[pathname] ?? 0) + 1;
      if (pathname === "/favicon.ico") { response.writeHead(204).end(); return; }
      // A source that answers once and then accepts every request without ever answering it.
      if (pathname === "/nested/hanging.json") {
        if (requests[pathname] === 1) response.setHeader("Content-Type", "application/json").end(JSON.stringify(linkRuntime("up")));
        return;
      }
      let filename = path.resolve(publicRoot, `.${pathname}`);
      if (filename !== publicRoot && !filename.startsWith(publicRoot + path.sep)) { response.writeHead(403).end(); return; }
      if (fs.statSync(filename).isDirectory()) filename = path.join(filename, "index.html");
      response.setHeader("Content-Type", mime[path.extname(filename)] ?? "application/octet-stream");
      response.end(fs.readFileSync(filename));
    } catch { response.writeHead(404).end(); }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  const page = await browser.newPage();
  const failures = [];
  const ignoredStates = [];
  page.on("console", message => { if (message.text().includes("Ignoring a lab state")) ignoredStates.push(message.text()); });
  page.on("pageerror", error => failures.push(error.message));
  page.on("response", response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(url);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "2");
  await expect(page.locator("body")).toHaveAttribute("data-links", "1");
  await expect(page.locator(".react-flow__node-topology-node")).toHaveCount(2);
  await page.locator('.react-flow__node[data-id="client"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-selected", "client");
  await page.getByRole("button", { name: "Dispose", exact: true }).click();
  await expect(page.locator("#viewer")).toBeEmpty();
  await page.getByRole("button", { name: "Remount", exact: true }).click();
  await expect(page.locator(".react-flow__node-topology-node")).toHaveCount(2);

  // The page puts the spotlight on nodes by name: the others fade until it ends. A name the lab does not have is left out.
  await page.getByRole("button", { name: "Spotlight", exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="server"] .topology-node')).toHaveCSS("opacity", "0.3");
  await expect(page.locator('.react-flow__node[data-id="client"] .topology-node')).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Everything", exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="server"] .topology-node')).toHaveCSS("opacity", "1");

  // Node states come and go on the mounted topology.
  await page.getByRole("button", { name: "Live", exact: true }).click();
  await expect(page.locator(".topology-node-runtime-badge")).toHaveCount(1);
  await expect(page.locator('.react-flow__node[data-id="client"] .topology-node-runtime-badge')).toHaveClass(/state-stopped/);
  // A state that cannot be used is refused each time it is given, and the one on the canvas stays.
  await page.getByRole("button", { name: "Refuse", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-refused", "2");
  await expect(page.locator(".topology-node-runtime-badge")).toHaveCount(1);
  // The card of a node tells its state; its code is fetched once the pointer rests on a node.
  await page.locator('.react-flow__node[data-id="client"]').hover();
  await expect(page.getByTestId("node-hover-card-state")).toHaveAttribute("data-state", "stopped");
  await page.mouse.move(0, 0);
  await expect(page.getByTestId("node-hover-card")).toHaveCount(0);
  // A lab that is known not to be deployed shows so on every node; one of an unknown state shows nothing.
  await page.getByRole("button", { name: "Undeployed", exact: true }).click();
  await expect(page.locator(".topology-node-runtime-badge.state-undeployed")).toHaveCount(2);
  await page.getByRole("button", { name: "Static", exact: true }).click();
  await expect(page.locator(".topology-node-runtime-badge")).toHaveCount(0);
  await page.locator('.react-flow__node[data-id="client"]').hover();
  await expect(page.getByTestId("node-hover-card-kind")).toHaveText("linux");
  await expect(page.getByTestId("node-hover-card-state")).toHaveCount(0);
  await page.mouse.move(0, 0);

  // The auto layout is fetched on demand; it stacks a lab of two nodes in one column.
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-layout", "auto");
  const columns = await page.locator(".react-flow__node-topology-node").evaluateAll(nodes => nodes.map(node => new DOMMatrix(getComputedStyle(node).transform).e));
  assert.equal(columns.length, 2);
  assert.equal(columns[0], columns[1], "the auto layout places a lab of two nodes in one column");
  // A state given along with the topology is still there once the layout has placed the nodes.
  await expect(page.locator('.react-flow__node[data-id="client"] .topology-node-runtime-badge')).toHaveClass(/state-stopped/);

  // Exercise lazy renderer chunks after an external bundler relocates the package.
  await page.getByRole("button", { name: "Annotations", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-ready", "3");
  await expect(page.locator(".react-flow__node-group-node")).toHaveCount(2);
  await expect(page.locator(".react-flow__node-free-shape-node")).toHaveCount(2);
  await expect(page.locator(".react-flow__node-free-text-node")).toHaveCount(8);
  await expect(page.getByText("Packet walk", { exact: true })).toBeVisible();
  // With nodeDrag the devices of the lab can be moved; its groups, shapes and texts stay.
  await expect(page.locator(".react-flow__node-topology-node.draggable")).not.toHaveCount(0);
  await expect(page.locator(".react-flow__node.draggable:not(.react-flow__node-topology-node, .react-flow__node-network-node)")).toHaveCount(0);

  await page.goto(`${url}/nested/`);
  /** Presses a node, moves the pointer and lets go. Tells where the canvas had the node, and where it has it now. */
  const dragNode = async (frame, id, dx, dy) => {
    const node = frame.locator(`.react-flow__node[data-id="${id}"]`);
    const place = () => node.evaluate(element => { const matrix = new DOMMatrix(getComputedStyle(element).transform); return [matrix.e, matrix.f]; });
    const before = await place();
    await node.hover();
    const box = await node.boundingBox();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(0, 0);
    return { before, place };
  };
  // A state source the viewer cannot use leaves the topology drawn, without a state.
  for (const id of ["first", "second", "live", "undeployed", "unusable", "bridged", "colored", "hanging"]) {
    await expect(page.locator(`#${id}`)).toHaveAttribute("data-loaded", "true");
    await expect(page.frameLocator(`#${id} iframe`).locator(".react-flow__node-topology-node")).toHaveCount(2);
  }
  // The source of this one answers once; what happens when it hangs is checked further down.
  await expect(page.locator("#hanging")).toHaveAttribute("data-live", "");
  await expect(page.frameLocator("#first iframe").locator("html")).toHaveAttribute("data-clab-theme", "light");
  await expect(page.frameLocator("#second iframe").locator("html")).toHaveAttribute("data-clab-theme", "dark");
  await page.frameLocator("#first iframe").locator('.react-flow__node[data-id="client"]').click();
  await expect(page.locator("#first select")).toHaveValue("client");
  await expect(page.locator("#second select")).toHaveValue("");
  // The element follows the state its source gives, and takes one pushed by the page.
  await expect(page.locator("#live")).toHaveAttribute("data-live", "");
  await expect(page.locator("#live .clab-counts")).toHaveText("2 nodes · 1 links · 1 of 2 running");
  await expect(page.frameLocator("#live iframe").locator(".topology-node-runtime-badge")).toHaveCount(1);
  await page.locator("#live select").selectOption("server");
  await expect(page.locator("#live .clab-node-detail")).toHaveText("linux · alpine:3.23 · running · 172.20.20.3");
  // With hover-cards the card of a node shows what the inspector tells about it.
  await page.frameLocator("#live iframe").locator('.react-flow__node[data-id="server"]').hover();
  await expect(page.frameLocator("#live iframe").getByTestId("node-hover-card-state")).toHaveAttribute("data-state", "ready");
  await expect(page.frameLocator("#live iframe").getByTestId("node-hover-card-ipv4")).toHaveText("172.20.20.3");
  await page.mouse.move(0, 0);
  // With node-drag a node goes where it is dropped, on the grid, without being inspected, and
  // stays there when the next state of the lab arrives.
  await expect(page.locator("#live .clab-hint")).toHaveText("Drag a node to move it · Drag to pan · Scroll to zoom");
  await page.locator("#live select").selectOption("");
  const moved = await dragNode(page.frameLocator("#live iframe"), "client", 130, 70);
  await expect.poll(moved.place).not.toEqual(moved.before);
  const dropped = await moved.place();
  assert.deepEqual(dropped.map(value => value % 20), [0, 0], "a dropped node snaps to the grid");
  await expect(page.locator("#live select")).toHaveValue("");
  await page.waitForTimeout(1500);
  assert.deepEqual(await moved.place(), dropped, "a new state of the lab leaves a moved node where it is");
  // A source that answers null says that its lab is not deployed, and every node shows so.
  await expect(page.locator("#undeployed")).not.toHaveAttribute("data-live");
  await expect(page.locator("#undeployed .clab-counts")).toHaveText("2 nodes · 1 links · not deployed");
  await expect(page.frameLocator("#undeployed iframe").locator(".topology-node-runtime-badge.state-undeployed")).toHaveCount(2);
  await page.locator("#undeployed select").selectOption("server");
  await expect(page.locator("#undeployed .clab-node-detail")).toHaveText("linux · alpine:3.23 · not deployed");
  // Without hover-cards no card shows.
  await page.frameLocator("#undeployed iframe").locator('.react-flow__node[data-id="client"]').hover();
  await page.waitForTimeout(800);
  await expect(page.frameLocator("#undeployed iframe").getByTestId("node-hover-card")).toHaveCount(0);
  await page.mouse.move(0, 0);
  // Without node-drag the nodes stay where they are: dragging one pans the canvas.
  await expect(page.locator("#undeployed .clab-hint")).toHaveText("Drag to pan · Scroll to zoom");
  const fixed = await dragNode(page.frameLocator("#undeployed iframe"), "client", 130, 70);
  await page.waitForTimeout(300);
  assert.deepEqual(await fixed.place(), fixed.before, "a node cannot be moved unless the viewer is asked to allow it");
  await expect(page.locator("#second")).not.toHaveAttribute("data-live");
  await expect(page.locator("#unusable")).not.toHaveAttribute("data-live");
  await expect(page.locator("#unusable .clab-counts")).toHaveText("2 nodes · 1 links");
  await expect(page.frameLocator("#unusable iframe").locator(".topology-node-runtime-badge")).toHaveCount(0);
  await page.evaluate(state => document.getElementById("second").setRuntime(state), { nodes: [{ name: "other", state: "running" }, { name: "server", state: "running" }] });
  await expect(page.locator("#second .clab-counts")).toHaveText("2 nodes · 1 links · 2 of 2 running");
  // The page says that the lab is not deployed with null, and that it does not know with nothing.
  await page.evaluate(() => document.getElementById("second").setRuntime(null));
  await expect(page.locator("#second .clab-counts")).toHaveText("2 nodes · 1 links · not deployed");
  await expect(page.frameLocator("#second iframe").locator(".topology-node-runtime-badge.state-undeployed")).toHaveCount(2);
  await page.evaluate(() => document.getElementById("second").setRuntime());
  await expect(page.locator("#second .clab-counts")).toHaveText("2 nodes · 1 links");
  await expect(page.frameLocator("#second iframe").locator(".topology-node-runtime-badge")).toHaveCount(0);

  // A topology that cannot be drawn takes its state off the page, and no later state brings it back.
  const pushed = { nodes: [{ name: "other", state: "running" }, { name: "server", state: "running" }] };
  await page.evaluate(state => document.getElementById("second").setRuntime(state), pushed);
  await expect(page.locator("#second")).toHaveAttribute("data-live", "");
  await page.evaluate(() => { const second = document.getElementById("second"); second.setAttribute("annotations", "{"); second.refresh(); });
  await expect(page.locator("#second")).toHaveAttribute("data-error", "");
  await expect(page.locator("#second")).not.toHaveAttribute("data-live");
  await page.evaluate(state => document.getElementById("second").setRuntime({ nodes: [...state.nodes].reverse() }), pushed);
  await expect(page.locator("#second .clab-counts")).toHaveText("2 nodes · 1 links");
  await expect(page.locator("#second")).not.toHaveAttribute("data-live");
  await page.evaluate(() => { const second = document.getElementById("second"); second.removeAttribute("annotations"); second.refresh(); });
  await expect(page.locator("#second .clab-counts")).toHaveText("2 nodes · 1 links · 2 of 2 running");

  // Nodes named by their containers, null for the values a source does not have, and a bridge,
  // which is no container: it is not counted as stopped and has no state to show.
  await expect(page.locator("#bridged .clab-counts")).toHaveText("3 nodes · 2 links · 2 of 2 running");
  await expect(page.frameLocator("#bridged iframe").locator(".topology-node-runtime-badge")).toHaveCount(0);
  await page.locator("#bridged select").selectOption("br1");
  await expect(page.locator("#bridged .clab-node-detail")).toHaveText("bridge");
  await page.locator("#bridged select").selectOption("client");
  await expect(page.locator("#bridged .clab-node-detail")).toHaveText("linux · running");

  // The link color of the page gives way to the state of a link.
  const link = page.frameLocator("#colored iframe").locator(".react-flow__edge-path");
  await expect(link).toHaveCSS("stroke", "rgb(139, 122, 168)");
  await page.evaluate(state => document.getElementById("colored").setRuntime(state), linkRuntime("up"));
  await expect(link).toHaveCSS("stroke", "rgb(0, 223, 43)");
  await page.evaluate(state => document.getElementById("colored").setRuntime(state), linkRuntime("down"));
  await expect(link).toHaveCSS("stroke", "rgb(223, 43, 0)");
  await page.evaluate(() => document.getElementById("colored").setRuntime());
  await expect(link).toHaveCSS("stroke", "rgb(139, 122, 168)");

  // Without a viewer nobody is shown the state, so nobody asks for it: not an element that only
  // shows its YAML, nor one still out of view. Both ask once their topology is opened.
  assert.equal(requests["/nested/source.json"], undefined, "an element that shows only its YAML asks for no state");
  assert.equal(requests["/nested/lazy.json"], undefined, "an element out of view asks for no state");
  await page.locator("#source").getByRole("tab", { name: "Topology" }).click();
  await expect(page.locator("#source .clab-counts")).toHaveText("2 nodes · 1 links · 2 of 2 running");
  await page.locator("#lazy").scrollIntoViewIfNeeded();
  await expect(page.locator("#lazy .clab-counts")).toHaveText("2 nodes · 1 links · 2 of 2 running");

  // A source that hangs neither keeps its last state on screen nor stops the element asking.
  await expect(page.locator("#hanging")).not.toHaveAttribute("data-live", { timeout: 20000 });
  await expect.poll(() => requests["/nested/hanging.json"], { timeout: 20000 }).toBeGreaterThanOrEqual(3);
  // The source of #unusable was asked every second all along; the console names it once.
  assert.ok(requests["/nested/unusable.json"] > 3, "the unusable source is asked again and again");
  assert.equal(ignoredStates.length, 1, "a state that cannot be used is named once in the console");
  await page.evaluate(() => document.getElementById("first").remove());
  await expect(page.frameLocator("#second iframe").locator(".react-flow__node-topology-node")).toHaveCount(2);

  // A pinned diagram stays beside its text, and finds the node names of its lab there by itself.
  await page.goto(`${url}/nested/pinned.html`);
  const pinned = page.locator("#pinned");
  const fadedServer = page.frameLocator("#pinned iframe").locator('.react-flow__node[data-id="server"] .topology-node');
  await expect(pinned.locator("clab-topology")).toHaveAttribute("data-loaded", "true");
  await expect(pinned).toHaveAttribute("data-layout", "side");
  await expect(pinned.locator(".clab-node-ref")).toHaveText(["client", "server"]);
  await expect(pinned.locator(".clab-pin-names")).toHaveText("Pinned lab");
  const column = await pinned.locator("p").first().boundingBox();
  assert.ok((await pinned.locator(".clab-pin-panel").boundingBox()).x >= column.x + column.width, "a pinned diagram stands beside its text");
  await pinned.getByRole("button", { name: "client", exact: true }).click();
  await expect(pinned.locator(".clab-pin-names")).toHaveText("client");
  await expect(fadedServer).toHaveCSS("opacity", "0.3");
  // A node selected in the diagram is the one the text shows as picked.
  await page.frameLocator("#pinned iframe").locator('.react-flow__node[data-id="server"]').click();
  await expect(pinned.locator(".clab-pin-names")).toHaveText("server");
  await expect(pinned.locator('.clab-node-ref[aria-pressed="true"]')).toHaveText(["server"]);
  await expect(fadedServer).toHaveCSS("opacity", "1");
  // The diagram follows the text once nothing is picked, and stays on screen while the page scrolls.
  await pinned.getByRole("button", { name: "Clear the selection" }).click();
  await pinned.getByText("The client asks.").evaluate(element => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3, behavior: "instant" }));
  await expect(pinned.locator(".clab-pin-names")).toHaveText("client");
  await expect(pinned.locator(".clab-pin-panel")).toBeInViewport({ ratio: 1 });
  assert.deepEqual(failures, []);
  console.log("Packed clab-viewer: dependency-free npm install, portable types, bundled API, lifecycle, layouts, lab state, isolated HTML embeds, and pinned diagrams passed.");
} finally {
  await browser?.close();
  // Requests the hanging source never answered are still open.
  server?.closeAllConnections();
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  fs.rmSync(temporary, { recursive: true, force: true });
}
