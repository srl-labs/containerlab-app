# Change Log

## [0.28.1] - 2026-12-02

- With containerlab 0.83, SR Linux and SR-SIM nodes are listed once in the running labs, with their management address, instead of a second `<node>-netns` entry for the container holding the node's network.
- With no folder open, such as on a fresh host over Remote-SSH, containerlab commands run again when `~/.clab` does not exist yet, instead of reporting that containerlab was not found and its version could not be detected.

## [0.28.0] - 2026-11-26

- Lab guides: a `.clab.md` file next to a topology, such as `srl-pair.clab.md` beside `srl-pair.clab.yml`, shows as a step-by-step guide in the topology view's **Guide** tab. Its code blocks run their command on the lab's nodes (`exec=srl1,srl2`) or type their lines into a node's shell (`terminal=srl1`), each after asking the first time (or once for the whole guide), and every block has a checkmark to follow progress. The guide reloads when its file changes, and a lab without one offers **Create guide**, which writes a first guide with the lab's node names.
- **Attach Shell** on a local node opens the node's shell as the terminal's own process. The terminal closes when the shell ends, instead of staying under the node's name with a shell of this computer, where the next lines meant for the node would have run. A shell that cannot start keeps its error on screen until Enter.
- Fix packet capture on distributed SR-SIM nodes, such as an SR-7s, from the explorer and the topology canvas: containerlab rejected their containers as no node of the lab, and Edgeshark could not find the container or the SR OS port the canvas named. Link impairments set from the canvas find these nodes too.
- **Curve** link style in **Lab Settings → Appearance → Link style**, next to Straight and Elbow, with a **Curvature** slider. Curved links leave the side of the node that faces the other end, keep endpoint labels readable along the curve, and run parallel links side by side. The style is saved per lab.
- `.clab.gotmpl` topology templates open on the canvas again, drawn from what containerlab renders, so nodes and links made by loops and variables show up and a running template lab gets link states, captures and node actions. A template opens read-only; annotations are still saved, and a toolbar chip names the variables files and opens the template as text.
- Labs whose name uses an environment variable, such as `name: lab-${USER}`, show link states and traffic stats on the canvas: the name is expanded the way containerlab does it, locally and on lab hosts.
- The YAML editor knows the link `netem` impairment settings from containerlab's current schema.

## [0.27.0] - 2026-11-07

- Packet capture on Docker and Podman no longer needs **Edgeshark**: lab links open in Wireshark on this computer or Wireshark VNC, or save as a `.pcapng`, with containerlab 0.83.0 or newer, or a current clab-api-server. Edgeshark stays available as a capture method, and for interfaces that are no lab links, such as `eth0`.
- **Open Fabric View** on a running lab shows what is wrong with its SR Linux fabric and what changed: topology health, incidents, a history that can go back in time, lenses and every report. It runs `fcling` next to the lab and keeps its history until the lab is destroyed.
- The Fabric view can use another gNMI port for a lab, from its menu, for nodes that do not listen on 57400, such as ones EDA manages. Reports from the **Run fcling** entries use it too.
- The **Components** tab of SR-SIM nodes is now a chassis builder: it draws the chassis with its real slots and offers only the CPMs, cards, SFMs, XIOMs, and MDAs that chassis takes, using the hardware list SR-SIM ships in its images. Fixed hardware and fixed MDAs are shown as such, **Add starter hardware** sets up a first build, cards can be copied and dragged between slots, and what doesn't fit a chassis is marked on its slot with **Fit to** to fix it in one go.
- Saving a node template without a name or kind no longer closes the dialog and loses what was entered: the dialog stays open on the missing field.
- A node template without a base name can now be dragged onto the canvas: its nodes are named after the template.
- **Paste** in the YAML editor's menu now says when clipboard access is blocked, instead of doing nothing.
- fcli is replaced by fcling. Its menu entries run the same reports, and the setting `containerlab.extras.fcli.extraDockerArgs` is now `containerlab.extras.fcling.extraDockerArgs`.
- Build from the shared monorepo UI workspace, now named `@containerlab/clab-ui`.
- Restore the extension-specific Marketplace documentation.
- Release VSIX, Marketplace, and Open VSX artifacts independently through GitHub Releases.
- Fix Edgeshark capture on Podman by installing Edgeshark with the `gostwire` discovery hostname, which Podman can resolve.
- Run containerlab through the shared lab backend: lifecycle actions, terminals, capture, and impairments use the same code as the desktop app.
- Lab hosts: manage labs on hosts running `clab-api-server`, from any OS and without a local containerlab. Their labs show up in the explorer next to **This computer**, each host as a root with its status; every action runs on the host the lab belongs to. Topologies open as `clab-api://` files; deploy, node shell, SSH, telnet, logs, Wireshark capture, images, and Edgeshark work through the API Server. New settings `containerlab.connections` and `containerlab.localConnection`.
- Lab hosts and **This computer** are saved per machine: a remote window (SSH, WSL, Dev Container) has its own lab hosts instead of the ones added on the local machine.
- A **Lab Hosts** page in the Containerlab settings adds, signs in to, edits, signs out of, and removes lab hosts, with each host's CPU, memory, and disk, and shows or hides **This computer**. **Containerlab: Manage Lab Hosts** and the server button in the explorer title bar open it.
- When containerlab cannot run on this machine, **This computer** shows what is missing, with the commands that fix it, and **Check Again**.
- The extension now activates without containerlab, Docker, or the `clab_admins` group, so lab hosts work on machines that cannot run labs.
- **Containerlab: Open Labs Overview** (and the dashboard button in the explorer title bar) opens an editor tab with a card per lab of every lab host: a thumbnail of its topology, its state, uptime, and live CPU and memory of running labs, with open, deploy, and destroy.
- TopoViewer can show each running node's CPU usage on the canvas (**Lab Settings → Appearance → CPU usage on nodes**, off by default). In the boxed node style the value sits inside the box, in the box's text color.
- Faster startup and lab opening:
  - The explorer appears without waiting for the containerlab, Docker, and share session checks, which now run in the background. Topology files are searched for while the extension starts.
  - The explorer no longer redraws every second while labs run; interface traffic counters only update the TopoViewer.
  - TopoViewer loads about 1.4 MB less script before it draws: the auto layout engine, the syntax highlighting of text annotations, and the geo map worker load when they are used. The topology is read while the view loads, and the code editor is preloaded only once the lab has settled.
- Editing a topology on a lab host no longer makes nodes jump or the file blink in the explorer: saves replace the files in place instead of moving them aside first, and the TopoViewer ignores late reports of its own saves.
- A deleted node's name is free again for the next node (deleting `srl1`–`srl3` and adding one gives `srl1`, not `srl4`).
- The TopoViewer exports a lab as an editable Draw.io file with your layout, groups, shapes, and text, without containerlab or Docker: **Export SVG or Draw.io** in the toolbar (formerly **Capture Viewport as SVG**), then **Draw.io**. It replaces the **Graph (draw.io)** commands and their clab-io-draw container, so those commands and the `containerlab.drawioDefaultTheme` setting are gone.
- Annotations of nodes that no longer exist are removed, so a node added in the YAML no longer takes over a deleted node's position.

## [0.26.0] - 2026-07-07

- Deploy/runtime:
  - Added `containerlab apply` support from TopoViewer so topology changes can be applied to running labs without a full redeploy workflow.
- TopoViewer/editor:
  - Free-text annotations can now be edited directly on the canvas, including inline formatting controls and markdown preview while editing.
  - Text, shape, group, and traffic annotation edits apply immediately instead of requiring a separate visual-apply step.
  - Dragging nodes and annotations from the palette now shows a canvas-style preview before dropping.
  - Improved dirty-state detection so Apply is only needed when the topology content actually changed.
  - Better edit-mode behavior for deployed labs, including text annotation double-click handling after unlocking.
- SVG and Grafana export:
  - Reworked SVG export so exported topology geometry matches the canvas much more closely.
  - Improved rendering of node icons, endpoint bubbles, links, labels, free-shape annotations, and free-text annotations in exports.
- Explorer/runtime:
  - Container logs remain available for exited containers.

## [0.25.0] - 2026-04-26

- TopoViewer/editor:
  - Uses the shared published `@srl-labs/clab-ui` runtime package, keeping VS Code aligned with the standalone UI implementation.
- Images:
  - Added a container image manager webview.
- Explorer and webviews:
  - Improved explorer quick actions and endpoint tree expansion.

## [0.24.0] - 2026-03-08

- TopoViewer/editor:
  - Traffic annotations on canvas with better rendering responsiveness and rate-label UX.
  - Live preview of panel edits on the canvas.
  - Restored Shift+Click node link creation.
  - Improved editor panel UX (show Apply only for real changes, standardized number steppers).
  - Allow editing node icon and label in unlocked running labs.
  - Better Monaco behavior in webviews, including a VS Code sandbox paste workaround.
  - Better stability for large labs and live YAML edits.
- Grafana export:
  - Expanded export capabilities and improved rate label styling/options (including hover/hide behavior).
  - Improved legend and SVG export handling.
- Deploy/runtime and connectivity:
  - Added timer to deploy/destroy lifecycle modal.
  - Improved SSH hostname handling for distributed SR-SIM nodes.
  - Improved running-labs uptime parsing for long Docker uptime units.
- Tooling and schema:
  - Migrated linting from ESLint to Oxlint with stricter rules.
  - Synced `clab` schema from upstream.

## [0.23.0] - 2026-02-19

- Major TopoViewer/editor architecture refresh:
  - Continued migration from legacy Cytoscape internals to React Flow (xyflow) with Zustand-based state domains.
  - Improved processing-state handling and overall UI responsiveness.
- TopoViewer/editor improvements:
  - New SVG-to-Grafana export flow with advanced options.
  - Expanded editing UX for groups/annotations, context actions, lock-state behavior, and undo/redo reliability.
  - Added and refined link/network editing (including IPv4/IPv6 link fields and persisted link-based edits across node-id rename).
  - GeoMap improvements with better details and city initialization.
  - Performance and stability fixes across editor interactions.
- UI and webviews:
  - Material UI rollout across extension webviews for a more consistent look and behavior.
  - Better deploy/destroy transition and multiple panel/style refinements.
- Explorer and compatibility:
  - Treeview tweaks (lazy loading, scan safeguards, SR-SIM grouping, and context menu cleanup).
  - Better compatibility handling for labs created with earlier extension versions.

## [0.22.3] - 2026-01-13

- Fixes

## [0.22.2] - 2026-01-12

- Fixes

## [0.22.1] - 2026-01-08

- Fixes

## [0.22.0] - 2026-01-06

- TopoViewer rewritten in React
- TopoViewer/editor:
  - Undo/Redo support (Ctrl+Z / Ctrl+Shift+Z)
  - When custom icons are used in lab, they will be copied to lab folder.
  - Per-link endpoint label offset overrides
  - Global endpoint label offset setting
- Fixes

## [0.21.0] - 2025-12-03

- Events, with clab 0.72.0 the extension does not poll anymore, everything is streamed from clab
- TopoViewer/editor:
  - Show interface stats/histogram in link properties
  - Alligned Panel style to have a window look
  - Shapes, you can now freely add shapes, like rectangles and arrows
  - Text and shapes are now rotateable
- Several Fixes

## [0.20.0] - 2025-11-17

- TopoViewer/editor:
  - Custom Icon Support
  - Markdown support for freetext
- Fixes:
  - Fix interface capture (vnc) with multiple selected interfaces
  - Fix type deletion

## [0.19.8] - 2025-11-12

- TopoViewer/editor:
  - Unified the grid manager, added configurable/persisted grid line width
  - Improved bridge alias workflows
  - Panel network editor and viewport saver stay aligned with annotations so alias metadata survives saves without forcing manual reloads.
  - Added a native loading/saver screen so TopoViewer hydrates saved state and fetches deployment info in parallel before the UI appears.
- Fixes:
  - More resilient deployment-state detection when switching between view/edit modes.

## [0.19.7] - 2025-10-30

- Allow `cisco_iol` node kinds to expose and persist the `type` field the same way Nokia kinds do.

## [0.19.6] - 2025-10-24

- fix link creation

## [0.19.5] - 2025-10-23

- fluent transition between deploy/destroy on TV
- fixes

## [0.19.4] - 2025-10-11

- clab 0.71.0 support
- fixes

## [0.19.3] - 2025-10-2

- refresh docker images when node editor panel is opened
- fixes

## [0.19.0] - 2025-09-29

- TopoViewer/editor:
  - Improve custom nodes with interface patterns
  - Hover menu for networks
  - Custom nodes and Network can now be added mutliple times
  - sr-sim ssh and links support for distributed nodes
  - sr-sim mda fixes for integrated types
  - Env files
- General
  - Running Labs treeview now refreshes more specific in 5 seconds
  - Fixes

## [0.18.0] - 2025-09-25

- TopoViewer/editor:
  - Add SR-SIM component support to TopoViewer
  - Add regex capture groups to bulk link creation
  - Show labels on select option

## [0.17.5] - 2025-09-19

- TopoViewer/editor:
  - Lock the lab by default
  - Fixes

## [0.17.3] - 2025-09-11

- Refactor
- Fixes

## [0.17.2] - 2025-09-09

- Fixes

## [0.17.1] - 2025-09-06

- TopoViewer/editor:
  - Lab settings panel for topology-wide configuration
  - Node editor with full node property management
  - Link editor with extended link support and properties
  - Node templates support
  - Kind support and inheritance from it with live badge updates
  - UI improvements
  - Dynamic webview panel titles using lab names
  - Resolve interface aliases to actual names in capture commands
  - YAML image completion improvements
- Fixes:
  - Fixed node search functionality when external nodes exist (#337)

## [0.16.5] - 2025-08-22

- TopoViewer/editor:
  - Copy/Paste Feature
- General:
  - Fix blank vnc

## [0.16.3] - 2025-08-22

- TopoViewer/editor:
  - UI improvements like, better selection and delete selections, shortcuts docs
  - Fixes
- General:
  - Support for networks (bridges, macvlan, mgmt, ... )

## [0.16.1-2] - 2025-08-19

- TopoViewer/editor:
  - Filterable dropdowns
  - Node Positions are now saved in the .annotations.json
  - Autosave positions in viewer mode
  - Panels are now dragable
  - Split view toggle
  - Fixes and cosmetics

## [0.16.0] - 2025-08-15

- TopoViewer/editor:
  - Groups can now be freely styled
  - Streamlined object interaction ( now only via right click )
  - Bulk link creation
  - fixes
- General:
  - Filters now support regex
  - fixes

## [0.15.0] - 2025-08-13

- TopoViewer/editor
  - Unified editor and viewer in typescript; cleaner shared templates and managers (navigation bar partials, manager registry, logging).
  - Floating action panel/buttons; improved stacked navigation and contextual actions; consistent pointer/hover affordances.
  - Improved edit/view mode switching and reload behavior; automatic reload on lab state change; fewer panel recreations.
  - Performance improvements and reduced duplication; faster tooltips; grid/layout fixes; persistent state across tabs.
  - Enhancements: free text annotations (with color/background handling), undo support, link editing fixes, properties panel fixes, SVG export refactor.

- Lab sharing
  - GoTTY web terminal sharing: attach/detach/reattach and copy link from the tree view.

## [0.14.0] - 2025-08-01

- Wireshark capture is now by default via noVNC
- Wireshark now fully relies on Edgeshark, no local tcpdump anymore
- TopoViewer supports new schema with groups
- QOL features and fixes

## [0.13.8] - 2025-06-28

- performance enhancements
- fixes

## [0.13.5] - 2025-06-28

- fcli (fabric-wide CLI for SR Linux)
- TopoViewer/Editor enhancements:
  - LayoutManager
  - Node type field
  - Fixes

## [0.13.3] - 2025-05-29

- Deploy labs from Git/HTTP URLs and local files
- Improved favorite lab handling
- TopoViewerEditor enhancements:
  - Queued updates and YAML schema validation
  - Offline assets and group manager so users can create groups
- Enhanced Inspect labs webview
- Draw.io graph generation commands for horizontal and vertical layouts
- Additional deploy/destroy arguments via settings
- Tree view now filters container interfaces
- Tree view overhaul:
  - Separate views for running and undeployed labs
  - Show local folder structure for undeployed labs
  - Button to hide labs not owned by the user
  - View welcome shown when no labs are discovered
  - Search button on both views for filtering labs
- Bundled extension resources resulting in a ~6 MB VSIX

## [0.12.1] - 2025-05-01

- TopoEditor: now supports link editing
- TopoViewer: can now be used with undeployed labs

## [0.12.0] - 2025-04-26

- TopoViewer Editor - a full GUI for authoring Containerlab topology files webview:
  - Viewport “+” button for adding nodes
  - Shift+Click on the canvas to place a new node at the click position
    - Node context-menu (right-click) on each node:
    - Edit Node — open its properties panel
    - Delete Node — remove the node
    - Add Link — begin link creation
  - Shortcuts

    | Shortcut                | Action              |
    | ----------------------- | ------------------- |
    | Shift + Click (canvas)  | Add node at pointer |
    | Shift + Click (on node) | Begin link creation |
    | Alt + Click (on node)   | Delete node         |
    | Alt + Click (on link)   | Delete link         |

## [0.11.2] - 2025-04-10

- Fix: welcome page
- Patch: support for containerlab 0.68.0

## [0.11.1] - 2025-04-10

- Fix: update terminal name for Telnet

## [0.11.0] - 2025-04-09

- Changed the look and feel of the welcome page
  - Example topology now has 2 nodes and a link connecting them
- Added badge to the extension icon which shows number of running labs
  - Hovering over the extension icon shows a tooltip which also reflects the running lab count
- Added 'Connect (Telnet)' to context menu of node in tree view. Telnets to a node using `docker exec -it <node> telnet 127.0.0.1 <port>`
  - <port> defaults to 5000, but is changeable with user modifiable setting of `containerlab.node.telnetPort`
- Added 'SSH (All nodes)' to context menu of lab in tree view. Opens VS Code terminals which SSH to all lab nodes

## [0.10.0] - 2025-03-25

- Changed the way of updating the tree
- Welcome page with a quick start guide
- Managing default SSH user per kind via settings
- Open in browser for exposed ports

## [0.9.2] - 2025-02-27

- TopoViewer enhancements
- Fix: new version will not interfere with extension activation

## [0.9.1] - 2025-02-27

- Fixes for link impairments via webview (may remain buggy for some OS until the next clab release)

## [0.9.0] - 2025-02-23

- Performance improvements
- Link impairments via webview
- Extension only activates if Linux or WSL
- Warnings when destroy, deploy or redeploy with cleanup
- TopoViewer enhancements:
  - Ctrl+Click: connect to the node via SSH
  - Shift+Click (non-group): create a new group and reassign the clicked node to it
  - Shift+Click (group): open the editor panel to modify an existing group
  - Alt+Click: release the node from its group and remove an empty group if applicable
  - Regular click: toggle the display of node properties in the UI
  - Drag & drop: assign a node to a group by dragging it into the desired group
  - New viewport button to add groups for easier group creation
  - Enhanced node actions to release a node from its group directly

## [0.8.1] - 2025-02-18

- Make TopoViewer the default graph action
- Add commands to the editor tab context menu (right-click on the open editor tab)
- Add TopoViewer support for getting labPath via the open editor filepath

## [0.8.0] - 2025-02-14

- TopoViewer enhancement by @asadarafat
  - Added topology management with preset layout saving and reload functionality
  - Implemented MAC address detection and subinterface discovery system
  - Enhanced link operational state detection and WebSocket-based property updates
  - Improved UI responsiveness with streamlined node/link panels and action handling
- fixes

## [0.7.0] - 2025-02-09

- Save command for labs and nodes
- Packet capture with Edgeshark supports multi-interface selection (Ctrl/Cmd+Click)
- Packetflix port is now configurable
- fixes

## [0.6.2] - 2025-02-04

- Fix containerlab version check (now sudoless)

## [0.6.1] - 2025-02-04

- The extension now works fully sudoless with containerlab 0.64.0
- fixes for version check and installation

## [0.5.5] - 2025-02-01

- Version check and installation of Containerlab by @FloSch62
- Interface capture by @Kaelemc
- Interface impairment by @Kaelemc
- Edgeshark install/uninstall by @Kaelemc
- Hostname discovery by @FloSch62

## [0.4.0] - 2025-02-01

- Refactor the tree provider by @kaelemc in https://github.com/srl-labs/vscode-containerlab/pull/35
- Initial integration of TopoViewer via git submodule topoViewer-frontend by @asadarafat in https://github.com/srl-labs/vscode-containerlab/pull/38

## New Contributors

- @asadarafat made their first contribution in https://github.com/srl-labs/vscode-containerlab/pull/38

## [0.3.0] - 2025-26-01

- Fix selected lab status turning grey on selection by @FloSch62 in https://github.com/srl-labs/vscode-containerlab/pull/24
- Add lab folder to workspace by @FloSch62 in https://github.com/srl-labs/vscode-containerlab/pull/25
- Add command to open lab folder in a new window by @FloSch62 in https://github.com/srl-labs/vscode-containerlab/pull/26
- Add copy sub-menu for containers by @kaelemc in https://github.com/srl-labs/vscode-containerlab/pull/27
- Add exec command setting and mapping by @kaelemc in https://github.com/srl-labs/vscode-containerlab/pull/28
- Open draw.io by @FloSch62 in https://github.com/srl-labs/vscode-containerlab/pull/30
- Inspect for labs by @FloSch62 in https://github.com/srl-labs/vscode-containerlab/pull/31

## [0.2.1] - 2025-25-01

- Add buttons for shell, SSH and logs next to containers

## [0.2.0] - 2025-25-01

- Check if containerlab is installed

## [0.1.0] - 2025-25-01

- Initial public release

## [0.0.1] - 2025-22-01

- Initial release
