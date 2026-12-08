---
description: Keep a topology in view beside the text that explains it, and highlight the nodes each paragraph is about.
---

# Pin a diagram beside the text

A walkthrough explains a lab one node at a time. Pin the diagram, and it stays in view while the reader scrolls and highlights the nodes each paragraph is about.
{ .lead }

The section below is pinned. Scroll through it, select a node name in the text, or select a node in the diagram.

```clab file="examples/fabric.clab.yml" annotations="examples/fabric.clab.yml.annotations.json" title="Leaf–spine fabric" pin="right"
```

## Walk the fabric { #example }

The lab is a two-tier fabric: three leaves, two spines, and one client behind each leaf. This paragraph names no node, so the diagram shows the whole lab.

### The spines

`spine1` and `spine2` connect to every leaf and to nothing else. Traffic between two leaves always crosses one of them, so the fabric keeps working when one spine is down.

Both spines are the `ixrd3` type of SR Linux. This paragraph names no node either: the spines stay highlighted until the next heading.

### The leaves

Every leaf has two uplinks, one to each spine, on the ports `e1-49` and `e1-50`. The port `e1-1` is for a client.

- `leaf1` connects `client1`.
- `leaf2` connects `client2`.
- `leaf3` connects `client3`.

### One leaf

A code block that has a node name as its title is about that node:

```text title="leaf1"
set / interface ethernet-1/49 admin-state enable
set / interface ethernet-1/50 admin-state enable
set / interface ethernet-1/1 admin-state enable
```

The clients are plain Linux containers. `client1` reaches the fabric through its `eth1` interface.

### From client to client

<span data-clab-node="client1 leaf1 spine1 leaf3 client3">A packet from client1 to client3</span> enters the fabric at `leaf1`, crosses a spine, and leaves it at `leaf3`. Nodes that are linked to each other show the links between them, so the diagram draws the path.

The file is wiring only. Addresses and routing are up to you; the [fabric example](../examples/fabric.md) has the topology to download.

<!-- /clab -->

## Pin a fence

Add `pin="right"` or `pin="left"` to a [`clab` fence](index.md). The text after the fence belongs to the diagram, up to a `<!-- /clab -->` line. Without that line the section runs to the next pinned fence or to the end of the page.

````markdown
```clab file="examples/fabric.clab.yml" annotations="examples/fabric.clab.yml.annotations.json" pin="right"
```

## The spines

`spine1` and `spine2` connect to every leaf.

<!-- /clab -->
````

A pinned diagram shows only its canvas. Its panel has the title, and the options of the fence still apply: add `toolbar="true"` for the YAML tabs, or `height` for a fixed height.

## Name the nodes

The diagram highlights the nodes of the text that is about 40 % down the window, below a header that stays on screen. Text that names no node keeps the last highlight; a heading ends it.

| In the text | Refers to |
| --- | --- |
| Inline code that is exactly a node name, such as `` `leaf1` `` or `` `@leaf1` `` | That node |
| A code block with a node name as its title, `title="leaf1"` | That node, for the whole block |
| Any element with `data-clab-node="leaf1 spine1"` | The nodes it lists |

One node shows all of its links. Several nodes that are linked to each other, such as the hops of a path, show the links between them.

Use `data-clab-node` for a phrase that should refer to nodes without naming them, or for a block of your own:

```markdown
<span data-clab-node="client1 leaf1 spine1 leaf3 client3">A packet from client1 to client3</span> crosses a spine.
```

## What readers can do

- **Pick a node.** A node name in the text is a button. It keeps that node highlighted while the reader scrolls on, until they select it again, select another one, or clear it in the panel. Selecting a node in the diagram does the same and marks its name in the text.
- **Stop following.** **Follow text** turns the highlighting on scroll off and on.
- **Resize.** Drag the edge of the panel that faces the text, or focus it and use the arrow keys. A double-click or ++home++ returns to the automatic width.
- **Move.** Drag the panel by its bar and drop it anywhere. It then floats over the page, and the text gets its full width back. The button in the bar, or a double-click on the bar, puts it back beside the text.
- **Enlarge.** The last button in the bar shows the diagram over the whole page for a closer look. ++esc++ or the same button returns.
- **Hide.** The handle on the panel moves the diagram out of the way and leaves a tab at the edge of the window.

The browser remembers the width and **Follow text** for the site, and a hidden or moved diagram until its tab is closed.

## Where the diagram goes

The diagram takes the free margin of the page first. When the margin is too narrow, the text gives it the rest of the room.

| Option | Default | Purpose |
| --- | --- | --- |
| `pin` | None | `right` or `left`: the side of the text the diagram stays on |
| `pin-placement` | `auto` | `inside` leaves the page margin alone and takes room from the text only. `outside` uses the margin only and never narrows the text. `float` keeps the diagram over the page in a corner of the window, where it takes no room at all |
| `pin-anchor` | `bottom` | With `pin-placement="float"`: the `top` or the `bottom` corner on the side of `pin` |
| `pin-width` | Fitted to the page | Width of the panel in pixels, from 300 to 900 |
| `pin-follow` | `true` | `false` starts with **Follow text** off |
| `pin-auto-refs` | `true` | `false` only takes `data-clab-node` as a reference to a node, not inline code or the titles of code blocks |
| `pin-sidebar` | The sidebars of Zensical | CSS selector of the sidebar on the side of the diagram, or `none` to leave the sidebars alone |
| `pin-label` | `Topology` | Text on the handle and on the button of narrow pages |

On a narrow page, such as a phone, the diagram sits in the text where the fence is. Once the reader scrolls past it, a button brings it up from the bottom of the window, over the text.

In Zensical and Material for MkDocs, a diagram pinned on the right reaches into the column of the page outline, and one on the left into the navigation. That sidebar goes on below the diagram and scrolls there. While the diagram scrolls into place the sidebar ends above it, and a window too short for both hides the sidebar until the diagram is gone or hidden. `pin-placement="inside"` and `"float"` keep the sidebars where they are. For another theme, name its sidebar with `pin-sidebar=".my-outline"`.

## In plain HTML

Wrap the diagram and its text in `<clab-pinned>`. It ships in the same `component.mjs` and `component.css` as [`<clab-topology>`](reference.md#use-it-in-plain-html):

```html
<clab-pinned side="right">
  <clab-topology title="My lab">
    <pre>name: hello
topology:
  nodes:
    client: {kind: linux, image: alpine:3.23}
    server: {kind: linux, image: alpine:3.23}
  links:
    - endpoints: [client:eth1, server:eth1]</pre>
  </clab-topology>

  <p>The <code>client</code> sends a request.</p>
  <p>The <code>server</code> answers.</p>
</clab-pinned>
```

The [component reference](reference.md#pinned-sections) lists its attributes, its CSS properties, and the hooks for a page of your own.
