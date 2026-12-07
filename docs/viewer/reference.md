# Component reference

## Markdown options

Use a `clab` code fence at the top level of a Markdown page. Option values containing spaces must be quoted.

| Option | Default | Purpose |
| --- | --- | --- |
| `title` | Lab name from YAML | Accessible example title |
| `file` | Inline fence content | YAML file relative to `docs/` |
| `annotations` | Automatic layout | Annotations JSON file relative to `docs/` |
| `view` | `topology` | `topology`, `yaml`, or `split` |
| `borderless` | `false` | Canvas-only preset: removes the frame, surrounding panels, and grid; makes the canvas transparent. Individual options below override the preset. |
| `heading`, `toolbar`, `footer` | `true`, or `false` when borderless | Show or hide each surrounding panel independently |
| `inspector` | `false` | Node menu and the details of the selected node or link below the canvas, with **Show in YAML** |
| `controls` | `false` | Floating zoom and fit buttons on the canvas |
| `grid` | `dots`, or `none` when borderless | `dots`, `lines`, or `none` |
| `transparent` | Same as `borderless` | Let the page background show through the canvas |
| `theme` | `auto` | `auto`, `light`, or `dark`; auto follows the docs theme or the system preference on other sites |
| `node-labels` | `true` | Show device names |
| `link-labels` | Saved annotations, otherwise `show-all` | Interface labels: `show-all`, `on-select`, or `hide` |
| `link-style` | Saved annotations, otherwise `straight` | `straight` lines, `elbow` links with right-angle bends, or `curve` links that turn smoothly; elbow and curve labels read along each link |
| `link-curvature` | Saved annotations, otherwise `0.5` | How far `curve` links swing out, from `0.2` (almost diagonal) to `1` (a deep S) |
| `link-hover` | `false` | Highlight a hovered link and both of its devices, and fade the other links |
| `hover-cards` | `false` | Show a card with the details of the device or link the pointer rests on: kind and image, the ends of a link, and with a [lab state](#live-state) the state and the management addresses |
| `node-drag` | `false` | Let the reader move devices and networks by dragging them. A node that is dropped snaps to the grid, as it does in the apps; texts, shapes and groups stay where they are. The positions are not saved: loading the page again puts the nodes back |
| `zoom`, `pan` | `true` | Enable wheel/pinch zoom and dragging the canvas independently. Use `zoom="false"` to let the page scroll over the diagram. |
| `fit-padding` | `0.25` | Space around the fitted graph, from `0` to `2` |
| `layout` | `force` | How a topology without saved positions is laid out: a quick `force` layout, or `auto` for the layered layout of the apps, which loads on demand. A saved layout stays as it is; nodes added to the topology since are set below it |
| `loading` | `lazy` | Start near the viewport; use `eager` for the main diagram at the top of a page |
| `height` | `460` | Panel height in pixels, from 240 to 1000 |
| `filename` | File basename or `topology.clab.yml` | Name used when downloading |

A file reference and inline YAML cannot be combined. Missing files, malformed YAML, unknown options, and invalid annotations fail the docs build instead of silently leaving a broken example.

Boolean options accept `true` or `false` in Markdown. In HTML, an empty attribute means true, and `controls="false"` means false. See [customization recipes](customize.md) for combinations.

Fitting the topology never zooms in past twice its natural size, so a lab of two or three nodes does not fill the panel.

The [customization studio](customize.md#playground) applies these options to example labs and exports the matching Markdown, CSS, and annotations.

## Add it to another Zensical site

The Markdown extension lives in `tools/clab_docs` and installs with this repository's Python project. It emits `<clab-topology>` elements containing escaped YAML and static highlighted source. The browser component and renderer ship in the `@containerlab/clab-viewer` package's `dist/` directory.

1. Install this repository's Python project into your docs environment (`uv pip install /path/to/containerlab-app`).
2. Build the viewer with `pnpm viewer`, or obtain `dist/` from the `@containerlab/clab-viewer` npm package.
3. Copy the entire `dist/` directory to your site's `docs/assets/viewer/`.
4. Enable the extension and its assets in your Zensical configuration:

```toml
[project]
watch = ["docs/examples"]
extra_css = ["assets/viewer/component.css"]
extra_javascript = ["assets/viewer/component.mjs"]

[project.markdown_extensions]
"clab_docs.topology" = { docs_dir = "docs" }
```

Use these entries alongside your site's other settings. Asset URLs are relative to the component module, so sites served under a subpath work without a hardcoded domain. For details on registering assets, see [Zensical customization](https://zensical.org/docs/customization/).

Add every directory containing referenced YAML or annotations to `watch`. This makes Zensical rebuild the containing pages when an example changes, including during local preview. Use `zensical build --clean` when changing an installed extension itself.

## Use it in plain HTML

The custom element works without React in the host page. HTML-escape YAML when generating markup, particularly `&`, `<`, and `>`.

```html
<link rel="stylesheet" href="/viewer/component.css">
<script type="module" src="/viewer/component.mjs"></script>

<clab-topology title="My topology" filename="lab.clab.yml" view="split">
  <pre>name: hello
topology:
  defaults:
    kind: linux
    image: alpine:3.23
  nodes:
    client: {}
    server: {}
  links:
    - endpoints: [client:eth1, server:eth1]</pre>
</clab-topology>
```

Serve these files over HTTP(S). Set `theme="light"` or `theme="dark"` on an individual component, or let it follow the system preference. Zensical's `data-md-color-scheme` also works automatically. The optional `viewer-src` attribute can point to another hosted `viewer.html`. The component validates the frame's origin and source before handling messages; the frame receives the allowed parent origin in its URL.

Attributes are read when the element is first connected. To change the topology, replace the element with a new one. Removing a component tears down its iframe, event handlers, and observers. Zensical instant navigation therefore requires no manual initialization hook.

## Colors and dimensions

Set CSS custom properties on the element or a selector matching it. The component passes the canvas colors and font into its iframe; the frame stays isolated from the rest of your page's CSS.

| Property | Controls |
| --- | --- |
| `--clab-surface` | Component and canvas background |
| `--clab-raised` | Toolbar and controls surface |
| `--clab-text`, `--clab-muted` | Primary and secondary text |
| `--clab-accent` | Active controls and focus outline |
| `--clab-edge` | Optional link color; a link that shows its [state](#live-state) keeps the color of that state |
| `--clab-border` | Component separators |
| `--clab-font` | Component and node label font; use a system font for the fastest start |
| `--clab-radius`, `--clab-shadow` | Frame shape and shadow |
| `--clab-split` | Split columns, for example `2fr 1fr` |
| `--clab-height` | Responsive panel height, for example `clamp(260px, 50vh, 640px)`; omit the `height` attribute to use CSS |

```css
clab-topology.my-diagram {
  --clab-surface: #f5f3ff;
  --clab-text: #302455;
  --clab-accent: #7c3aed;
  --clab-edge: #8b7aa8;
  --clab-radius: 0;
  --clab-shadow: none;
  --clab-split: 2fr 1fr;
}
```

Choose `transparent="false"` to use a custom canvas background with the borderless preset.

## Live state

The viewer draws a topology file. Give it the state of the lab as well, and it shows whether the lab is deployed, which nodes run and which links are up, the way the apps do. The HTML element takes two more attributes, which the Markdown fence does not have:

| Attribute | Default | Purpose |
| --- | --- | --- |
| `runtime-src` | None | URL of the lab state as JSON; once its viewer is loaded, the element asks for it again and again while the page is visible |
| `runtime-interval` | `5` | Seconds between two requests, at least `1` |

```html
<clab-topology title="My lab" runtime-src="/labs/demo/state.json" runtime-interval="3" inspector>
  <pre>…</pre>
</clab-topology>
```

The state is a list of nodes. A `name` is the node name from the topology or the name of its container, and `state` is the container state. The other fields are optional; leave them out or set them to `null`:

```json
{
  "nodes": [
    {
      "name": "leaf1",
      "state": "running",
      "status": "Up 5 minutes (healthy)",
      "ipv4Address": "172.20.20.2",
      "ipv6Address": "3fff:172:20:20::2",
      "interfaces": [{ "name": "e1-1", "state": "up" }]
    },
    { "name": "leaf2", "state": "exited" }
  ]
}
```

A container name is matched to its node by the lab name in the topology file. A lab that runs under another name, deployed with `--name` or named from an environment variable, is matched by the node name its containers end with. A distributed SR-SIM node takes its state from the containers of its components, `<node>-<slot>`.

With a state the lab counts as deployed:

- A running node looks as it does without a state. A stopped or paused node dims and gets a badge, a node that starts pulses, and an unhealthy one gets an orange outline. `status` tells a starting or unhealthy node, in the words Docker uses.
- A node the state does not list shows as stopped.
- A link turns green when the interfaces at both of its ends are `up`, and red when one is not. Without the interfaces of both ends it keeps its color.
- The footer counts the running nodes, and the inspector adds the state and the management address of the selected node. A bridge is no container: it has no state and is not counted.
- With `hover-cards`, the card of a node tells its state and management addresses, and the card of a link the state of its ends.

A source that answers `null` says that the lab is not deployed. Every node then gets the grey badge the apps give the nodes of a lab that is not deployed, the footer and the inspector say so, and so do the hover cards.

A source that fails to answer, takes more than 10 seconds, or answers something else than this list or `null` says nothing about the lab: the topology is drawn without a state, as it is without a source.

To push the state instead, for example from a WebSocket, call `setRuntime` on the element once it is defined. Pass `null` for a lab that is not deployed, and nothing when its state is not known.

```js
await customElements.whenDefined("clab-topology");
document.querySelector("clab-topology").setRuntime({ nodes: [{ name: "leaf1", state: "running" }] });
```

## Loading performance

The static viewer shares the GUI's graph renderers without loading its editor, Monaco, map engine, or schema. Saved positions avoid automatic layout work. The `auto` layout fetches its layout engine, about 440 KB compressed, only for a topology without saved positions. Text, shape, group, and traffic annotations load their renderers only when used. Examples below the viewport and YAML-only examples defer the canvas entirely.

For an above-the-fold diagram, use `loading="eager"`, keep its annotations alongside its YAML, and serve the generated assets with gzip or Brotli compression and caching. Hashed asset filenames are safe to cache. Very large topologies, rich annotations, device speed, and network conditions affect startup time.

The component emits a bubbling `clab:loaded` event **after the graph has been fitted and painted**. Its `detail` includes `duration` in milliseconds from iframe creation, `nodes`, and `links`.

```js
document.addEventListener("clab:loaded", ({ detail }) => {
  console.log(`Topology ready in ${Math.round(detail.duration)} ms`);
});
```

In this repository, `pnpm docs:build && pnpm docs:perf` checks three cold loads per profile at 10 Mbps and 40 ms latency. At normal CPU speed, the page and viewer together must finish below one second from navigation. With 4× CPU slowdown, viewer startup must remain below one second; total page time is reported separately. The build enforces a 250 KB compressed startup budget and 25 KB CSS budget; `dist/startup-budget.json` records the measured files.

## Standalone viewer messages

The iframe first sends `clab-viewer:ready`. Its parent replies with `clab-viewer:render`, including `yaml`, optional raw JSON `annotations`, `theme` (`light` or `dark`), optional `borderless` (a boolean), optional `options`, and the optional [state of the deployed lab](#live-state) as `runtime`. Individual options override the borderless preset:

```js
frame.contentWindow.postMessage({
  type: "clab-viewer:render",
  yaml,
  theme: "light",
  borderless: true,
  options: {
    controls: true,
    background: "none", // "dots", "lines", or "none"
    transparent: true,
    nodeLabels: true,
    linkLabels: "on-select",
    linkStyle: "elbow", // "straight", "elbow", or "curve"
    linkCurvature: 0.5, // curve links only, from 0.2 to 1
    linkHover: true,
    hoverCards: true,
    nodeDrag: true, // let the reader move devices and networks
    layout: "auto", // "force" or "auto", for a topology without saved positions
    zoomOnScroll: false,
    panOnDrag: true,
    fitPadding: 0.15,
    appearance: { foreground: "#302455", edge: "#8b7aa8", font: "system-ui" }
  }
}, viewerOrigin);
```

| Message | Direction | Purpose |
| --- | --- | --- |
| `clab-viewer:loaded` | Viewer → parent | Returns node metadata, YAML line ranges, and link count after the fitted graph is painted |
| `clab-viewer:select` | Viewer → parent | The `id` of the selected node, or `null` with the selected `link`: its two `endpoints` and the `startLine` and `endLine` of its YAML. An `id` of `null` without a `link` says that the selection is cleared |
| `clab-viewer:error` | Viewer → parent | Parse or initialization error `message` |
| `clab-viewer:state` | Viewer → parent | After the topology or its state is drawn: `deployed`, `deployment` (`deployed`, `undeployed`, or `unknown` without a state), and for a deployed lab the `nodes` with their `id`, `state`, `status`, `ipv4Address` and `ipv6Address` |
| `clab-viewer:theme` | Parent → viewer | Update `theme` without remounting |
| `clab-viewer:runtime` | Parent → viewer | Replace the state of the lab with `runtime` without remounting: `null` for a lab that is not deployed, no `runtime` to clear it |
| `clab-viewer:fit` | Parent → viewer | Fit all nodes in the viewport |
| `clab-viewer:focus` | Parent → viewer | Inspect and focus a node by `id` |

JavaScript consumers can import `mountViewer` from `@containerlab/clab-viewer` and its stylesheet from `@containerlab/clab-viewer/styles.css`. Give the mount container a height. Its `viewerOptions` accepts the options above plus the `onNodeSelect` and `onLinkSelect` callbacks: one gets the id of the selected node, the other the selected link with its endpoints and its lines in the YAML, and each gets `null` when the selection moves on; top-level `onReady` receives the topology description after painting, and `onError` handles rendering errors. `borderless` and `runtime`, the state of the deployed lab or `null` for a lab that is not deployed, are top-level options. The returned handle's `setRuntime()` shows a new state, or none when called without one. Call its `unmount()` during cleanup or before replacing the topology. Since direct mounts share stores, use the HTML component or standalone iframe for multiple independent viewers on one page. The package bundles React and does not require it in the host application.
