/** Framework-independent documentation components. Each iframe isolates clab-ui's stores. */
const viewerUrl = new URL("viewer.html", import.meta.url);
const instances = new Set();
/** The sections that pin their diagram beside the text. */
const pinnedSections = new Set();
let sequence = 0;

const icons = {
  topology: '<path d="M8 5h8M6 7v10m12-10v10M8 19h8"/><rect x="3" y="2" width="6" height="6" rx="2"/><rect x="15" y="2" width="6" height="6" rx="2"/><rect x="3" y="16" width="6" height="6" rx="2"/><rect x="15" y="16" width="6" height="6" rx="2"/>',
  yaml: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  follow: '<path d="M4 7h9M4 12h6M4 17h9"/><circle cx="18" cy="12" r="2.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  shrink: '<path d="M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5"/>',
  dock: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const button = (action, label) => `<button class="clab-icon-button" type="button" data-action="${action}" aria-label="${label}" title="${label}">${icon(action)}</button>`;
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const theme = (element) => {
  const explicit = element.getAttribute("theme");
  if (explicit === "light" || explicit === "dark") return explicit;
  const scheme = document.body?.dataset.mdColorScheme;
  return scheme ? (scheme === "slate" ? "dark" : "light") : (systemTheme.matches ? "dark" : "light");
};
const booleanOption = (element, name, fallback) => element.hasAttribute(name) ? element.getAttribute(name) !== "false" : fallback;
/** A selected link as the viewer reports it: its two ends and the lines of the YAML that define it. */
const isLink = (link) => Boolean(link) && Number.isInteger(link.startLine) && Number.isInteger(link.endLine) &&
  Array.isArray(link.endpoints) && link.endpoints.every((end) => typeof end === "string");
/** A state source that takes longer than this to answer counts as one that does not answer. */
const RUNTIME_TIMEOUT = 10000;

export class ClabTopology extends HTMLElement {
  connectedCallback() {
    if (this.abort) return;
    // An async head script can upgrade a generated element before the HTML parser has
    // finished its children. Wait for the source/end marker before replacing the markup.
    if (this.hasAttribute("data-clab-generated") && !this.built && !this.querySelector("[data-clab-end]")) {
      this.sourceObserver ??= new MutationObserver(() => {
        if (this.querySelector("[data-clab-end]")) {
          this.sourceObserver.disconnect();
          this.connectedCallback();
        }
      });
      this.sourceObserver.observe(this, { childList: true });
      return;
    }
    this.abort = new AbortController();
    instances.add(this);
    if (!this.built) this.build();
    const { signal } = this.abort;
    this.addEventListener("click", (event) => this.onClick(event), { signal });
    this.addEventListener("keydown", (event) => this.onKeydown(event), { signal });
    this.querySelector("select").addEventListener("change", (event) => {
      this.send({ type: "clab-viewer:focus", id: event.target.value });
    }, { signal });
    this.observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        this.nearViewport = true;
        this.ensureViewer();
        this.observer.disconnect();
      }
    }, { rootMargin: "240px" });
    this.observer.observe(this);
    if (this.getAttribute("loading") === "eager") {
      this.nearViewport = true;
      this.ensureViewer();
      this.observer.disconnect();
    }
  }

  disconnectedCallback() {
    this.abort?.abort();
    this.abort = null;
    this.observer?.disconnect();
    this.sourceObserver?.disconnect();
    clearTimeout(this.loadTimeout);
    clearTimeout(this.copyTimeout);
    clearTimeout(this.runtimeTimeout);
    this.following = false;
    instances.delete(this);
    // Instant navigation may restore the element. Start a fresh handshake on reconnect.
    this.frame?.remove();
    this.frame = null;
    this.ready = false;
    delete this.dataset.loaded;
  }

  build() {
    this.built = true;
    // The panel of a pinned diagram has its title and its buttons: the diagram brings no frame of its own.
    const pinned = Boolean(this.closest("clab-pinned"));
    this.borderless = booleanOption(this, "borderless", false);
    this.dataset.theme = theme(this);
    this.dataset.borderless = String(this.borderless);
    this.classList.add("no-copy");
    const id = `clab-${++sequence}`;
    const source = this.querySelector("[data-clab-source]");
    const pre = this.querySelector(".clab-source") ?? this.querySelector("pre");
    this.yaml = source?.textContent ?? pre?.textContent ?? "";
    this.nodes = [];
    this.applyHeight();
    // All dynamic author content is assigned through textContent, never innerHTML.
    this.innerHTML = `
      <div class="clab-component-heading"><span class="clab-component-mark">${icon("topology")}</span><strong></strong></div>
      <div class="clab-toolbar">
        <div class="clab-tabs" role="tablist" aria-label="Topology presentation">
          ${["topology", "yaml", "split"].map((view) => `<button type="button" role="tab" id="${id}-${view}" aria-controls="${id}-panel" data-view="${view}">${icon(view)}<span>${view === "yaml" ? "YAML" : view === "split" ? "Split" : "Topology"}</span></button>`).join("")}
        </div>
        <div class="clab-actions">${button("fit", "Fit topology")}${button("copy", "Copy YAML")}${button("download", "Download YAML")}${button("expand", "Expand example")}</div>
      </div>
      <div class="clab-panels" id="${id}-panel" role="tabpanel" tabindex="0">
        <div class="clab-graph"><div class="clab-loading" role="status"><span class="clab-loader"></span><span data-clab-status>Preparing your topology…</span></div></div>
        <div class="clab-code"><div class="clab-file-label">${icon("yaml")}<span></span></div></div>
      </div>
      <div class="clab-inspector"><label><span class="clab-sr-only">Inspect a node</span><select aria-label="Inspect a node"><option value="">Inspect a node…</option></select></label><span class="clab-node-detail">Select a node to explore its configuration.</span><button type="button" data-action="source" hidden>Show in YAML ↗</button></div>
      <div class="clab-component-footer"><span class="clab-counts">YAML → topology</span><span class="clab-hint">Drag to pan · Scroll to zoom</span><span class="clab-feedback" role="status" aria-live="polite"></span></div>`;
    this.querySelector(".clab-component-heading strong").textContent = this.getAttribute("title") || "Network topology";
    this.querySelector(".clab-file-label span").textContent = this.getAttribute("filename") || "topology.clab.yml";
    this.pre = pre ?? document.createElement("pre");
    if (!pre) this.pre.textContent = this.yaml;
    if (!this.pre.querySelector("[data-line]")) {
      const code = document.createElement("code");
      this.yaml.replace(/\n$/, "").split("\n").forEach((text, index) => {
        if (index > 0) code.append("\n");
        const line = document.createElement("span");
        line.className = "clab-code-line";
        line.dataset.line = String(index + 1);
        line.textContent = text || " ";
        code.append(line);
      });
      this.pre.replaceChildren(code);
    }
    this.pre.className = "clab-source";
    this.pre.removeAttribute("hidden");
    this.pre.tabIndex = 0;
    this.pre.setAttribute("aria-label", "Topology YAML source");
    this.querySelector(".clab-code").append(this.pre);
    // The node inspector is opt-in; the other panels follow the borderless preset.
    for (const [option, selector] of Object.entries({ heading: ".clab-component-heading", toolbar: ".clab-toolbar", inspector: ".clab-inspector", footer: ".clab-component-footer" })) {
      this.querySelector(selector).hidden = !booleanOption(this, option, option !== "inspector" && !this.borderless && !pinned);
    }
    this.querySelector(".clab-hint").textContent = [
      booleanOption(this, "node-drag", false) ? "Drag a node to move it" : "",
      booleanOption(this, "pan", true) ? "Drag to pan" : "",
      booleanOption(this, "zoom", true) ? "Scroll to zoom" : ""
    ].filter(Boolean).join(" · ");
    if (!this.requestFullscreen) this.querySelector('[data-action="expand"]').hidden = true;
    this.setView(this.getAttribute("view") || "topology");
    if (this.querySelector(".clab-toolbar").hidden) {
      const panel = this.querySelector(".clab-panels");
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", this.getAttribute("title") || "Network topology");
    }
  }

  applyHeight() {
    if (this.hasAttribute("height")) this.style.setProperty("--clab-height", `${Math.min(1000, Math.max(240, Number(this.getAttribute("height")) || 460))}px`);
  }

  renderMessage() {
    return { type: "clab-viewer:render", yaml: this.yaml, annotations: this.getAttribute("annotations") ?? undefined, theme: theme(this), borderless: this.borderless, options: this.viewerOptions(), runtime: this.runtime };
  }

  /**
   * Show the state of the deployed lab: `{ nodes: [{ name, state, status, ipv4Address, ipv6Address,
   * interfaces: [{ name, state }] }] }`. Pass null for a lab that is not deployed: its nodes then
   * show as not deployed. Pass nothing when the state of the lab is not known.
   */
  setRuntime(runtime) {
    this.runtime = runtime;
    this.runtimeGiven = true;
    if (this.ready) this.send({ type: "clab-viewer:runtime", runtime: this.runtime });
  }

  /**
   * Put the spotlight on nodes, by their names: they stand out and the rest of the topology fades.
   * Nodes linked to each other show the links between them, other nodes all of their links. Pass
   * no names to end it. Names the topology does not have are left out.
   */
  highlight(nodes) {
    this.highlighted = Array.isArray(nodes) ? nodes.map(String) : [];
    if (this.ready) this.send({ type: "clab-viewer:highlight", nodes: this.highlighted });
  }

  /**
   * Keep the state current from the URL in `runtime-src`, asked every `runtime-interval` seconds.
   * The viewer draws the state and tells the panels what it shows, so nothing is asked before
   * there is one: not for an element still out of view, nor for one that only shows its YAML.
   */
  followRuntime() {
    const source = this.getAttribute("runtime-src");
    if (!source || !this.frame || this.following) return;
    this.following = true;
    const seconds = Number(this.getAttribute("runtime-interval"));
    const interval = Math.max(1, Number.isFinite(seconds) && seconds > 0 ? seconds : 5) * 1000;
    const { signal } = this.abort;
    const poll = async () => {
      // Nobody watches a hidden page; the next turn picks the state up again.
      if (!document.hidden) {
        // A source that hangs must not keep an old state on screen, nor hold up the next request.
        const request = new AbortController();
        const cancel = () => request.abort();
        signal.addEventListener("abort", cancel);
        const timeout = setTimeout(cancel, RUNTIME_TIMEOUT);
        try {
          const response = await fetch(new URL(source, document.baseURI), { cache: "no-store", signal: request.signal });
          // A source that answers null says the lab is not deployed; one that fails says nothing.
          this.setRuntime(response.ok ? await response.json() : undefined);
        } catch {
          // A source that stopped answering says nothing about the lab: show no state rather than an old one.
          if (!signal.aborted) this.setRuntime(undefined);
        } finally {
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
        }
      }
      if (!signal.aborted) this.runtimeTimeout = setTimeout(poll, interval);
    };
    void poll();
  }

  /**
   * Re-render with the element's current attributes and colors without reloading the viewer.
   * The YAML, presentation preset, and panel layout stay as built.
   */
  refresh() {
    if (!this.built) return;
    this.applyHeight();
    const nextTheme = theme(this);
    this.dataset.theme = nextTheme;
    if (this.frame) this.frame.style.colorScheme = nextTheme;
    this.closest("clab-pinned")?.syncChrome?.();
    // Before the first render, the handshake picks up the latest attributes on its own.
    if (!this.ready) return;
    delete this.dataset.loaded;
    this.loadStartedAt = performance.now();
    this.send(this.renderMessage());
  }

  setView(view) {
    if (!["topology", "yaml", "split"].includes(view)) view = "topology";
    this.dataset.view = view;
    for (const tab of this.querySelectorAll('[role="tab"]')) {
      const selected = tab.dataset.view === view;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && !this.querySelector(".clab-toolbar").hidden) this.querySelector(".clab-panels").setAttribute("aria-labelledby", tab.id);
    }
    this.querySelector(".clab-graph").hidden = view === "yaml";
    this.querySelector(".clab-code").hidden = view === "topology";
    this.querySelector('[data-action="fit"]').disabled = view === "yaml";
    if (this.nearViewport) this.ensureViewer();
  }

  ensureViewer() {
    if (this.frame || this.dataset.view === "yaml") return;
    const url = new URL(this.getAttribute("viewer-src") || viewerUrl.href, document.baseURI);
    url.searchParams.set("parentOrigin", location.origin);
    this.frameOrigin = url.origin;
    this.frame = document.createElement("iframe");
    // Matching schemes prevents browsers from painting an opaque iframe backdrop.
    this.frame.style.colorScheme = theme(this);
    this.frame.title = `${this.getAttribute("title") || "Network"} — interactive topology`;
    this.frame.src = url.href;
    this.frame.setAttribute("allow", "fullscreen");
    this.loadStartedAt = performance.now();
    this.querySelector(".clab-graph").append(this.frame);
    this.loading("Preparing your topology…");
    this.loadTimeout = setTimeout(() => this.loading("The viewer could not load. Your YAML is still available.", true), 30000);
    this.followRuntime();
  }

  loading(message, error = false) {
    this.toggleAttribute("data-error", error);
    // Preserve readable YAML if a canvas-only embed fails to render.
    if (this.borderless && error) this.setView("split");
    const loader = this.querySelector(".clab-loading");
    loader.hidden = false;
    loader.classList.toggle("clab-load-error", error);
    loader.querySelector("[data-clab-status]").textContent = message;
    if (error && !loader.querySelector("button")) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.action = "retry";
      retry.textContent = "Retry viewer";
      loader.append(retry);
    }
  }

  send(message) {
    this.frame?.contentWindow?.postMessage(message, this.frameOrigin);
  }

  viewerOptions() {
    const styles = getComputedStyle(this);
    const options = { appearance: {} };
    for (const [attribute, key] of Object.entries({ controls: "controls", transparent: "transparent", "node-labels": "nodeLabels", "link-hover": "linkHover", "hover-cards": "hoverCards", "node-drag": "nodeDrag", zoom: "zoomOnScroll", pan: "panOnDrag" })) {
      if (this.hasAttribute(attribute)) options[key] = booleanOption(this, attribute, true);
    }
    if (["dots", "lines", "none"].includes(this.getAttribute("grid"))) options.background = this.getAttribute("grid");
    if (["show-all", "on-select", "hide"].includes(this.getAttribute("link-labels"))) options.linkLabels = this.getAttribute("link-labels");
    if (["straight", "elbow", "curve"].includes(this.getAttribute("link-style"))) options.linkStyle = this.getAttribute("link-style");
    if (["force", "auto"].includes(this.getAttribute("layout"))) options.layout = this.getAttribute("layout");
    if (this.hasAttribute("link-curvature") && Number.isFinite(Number(this.getAttribute("link-curvature")))) options.linkCurvature = Math.min(1, Math.max(0.2, Number(this.getAttribute("link-curvature"))));
    if (this.hasAttribute("fit-padding") && Number.isFinite(Number(this.getAttribute("fit-padding")))) options.fitPadding = Math.min(2, Math.max(0, Number(this.getAttribute("fit-padding"))));
    for (const [key, variable] of Object.entries({ background: "--clab-surface", foreground: "--clab-text", surface: "--clab-raised", border: "--clab-border", accent: "--clab-accent", edge: "--clab-edge", font: "--clab-font" })) {
      const value = styles.getPropertyValue(variable).trim();
      if (value) options.appearance[key] = value;
    }
    return options;
  }

  receive(message) {
    if (message.type === "clab-viewer:ready") {
      this.send(this.renderMessage());
    } else if (message.type === "clab-viewer:loaded") {
      clearTimeout(this.loadTimeout);
      this.ready = true;
      this.querySelector(".clab-loading").hidden = true;
      this.nodes = message.nodes;
      const select = this.querySelector("select");
      select.length = 1;
      for (const node of this.nodes) select.add(new Option(node.id, node.id));
      this.links = message.links;
      this.renderCounts();
      this.dataset.loaded = "true";
      // The state may have changed while the topology was being drawn.
      if (this.runtimeGiven) this.send({ type: "clab-viewer:runtime", runtime: this.runtime });
      // A topology that is drawn again has no spotlight yet.
      if (this.highlighted?.length) this.send({ type: "clab-viewer:highlight", nodes: this.highlighted });
      this.dispatchEvent(new CustomEvent("clab:loaded", { bubbles: true, detail: { duration: performance.now() - this.loadStartedAt, nodes: this.nodes.length, links: message.links } }));
    } else if (message.type === "clab-viewer:state") {
      this.states = message.deployed === true && Array.isArray(message.nodes) ? new Map(message.nodes.map((node) => [node.id, node])) : null;
      this.undeployed = message.deployment === "undeployed";
      this.toggleAttribute("data-live", this.states !== null);
      this.renderCounts();
      this.renderDetail();
    } else if (message.type === "clab-viewer:select") {
      this.inspect(message.id, message.link);
    } else if (message.type === "clab-viewer:error") {
      clearTimeout(this.loadTimeout);
      this.loading(message.message, true);
    }
  }

  /** Show the selected node or, when a link is selected instead, that link: its details and its YAML lines. */
  inspect(id, link) {
    this.selected = this.nodes.find((node) => node.id === id);
    this.selectedLink = !this.selected && isLink(link) ? link : null;
    this.querySelector("select").value = this.selected?.id ?? "";
    this.renderDetail();
    const source = this.selected ?? this.selectedLink;
    this.querySelector('[data-action="source"]').hidden = !source;
    for (const line of this.pre.querySelectorAll("[data-line]")) {
      const n = Number(line.dataset.line);
      line.classList.toggle("clab-line-selected", Boolean(source && n >= source.startLine && n <= source.endLine));
    }
    if (this.dataset.view !== "topology") this.revealSource();
    this.dispatchEvent(new CustomEvent("clab:select", { bubbles: true, detail: { node: this.selected?.id ?? null, link: this.selectedLink } }));
  }

  /**
   * The selected node's kind and image, for a deployed lab its state and management address, and
   * for a lab known not to be deployed that it is not.
   */
  renderDetail() {
    const detail = this.querySelector(".clab-node-detail");
    if (!this.selected) {
      detail.textContent = this.selectedLink ? `Link · ${this.selectedLink.endpoints.join(" ↔ ")}` : "Select a node to explore its configuration.";
      detail.title = detail.textContent;
      return;
    }
    const parts = [this.selected.kind, this.selected.image];
    // The viewer lists the nodes that run as containers; a bridge is not one and has no state.
    const state = this.states?.get(this.selected.id);
    if (state) parts.push(state.state || "not running", state.ipv4Address || state.ipv6Address);
    else if (this.undeployed) parts.push("not deployed");
    detail.textContent = parts.filter(Boolean).join(" · ");
    detail.title = [detail.textContent, state?.status].filter(Boolean).join(" · ");
  }

  renderCounts() {
    const counts = [`${this.nodes.length} nodes`, `${this.links ?? 0} links`];
    if (this.states) {
      // Count the nodes the viewer gives a state, so one that is no container is not counted as stopped.
      const states = [...this.states.values()];
      counts.push(`${states.filter((node) => /run/i.test(node.state ?? "")).length} of ${states.length} running`);
    } else if (this.undeployed) {
      counts.push("not deployed");
    }
    this.querySelector(".clab-counts").textContent = counts.join(" · ");
  }

  revealSource() {
    const line = this.pre.querySelector(".clab-line-selected");
    // Scroll only the code pane, never the surrounding documentation page.
    if (line) this.pre.scrollTop += line.getBoundingClientRect().top - this.pre.getBoundingClientRect().top - 48;
  }

  async onClick(event) {
    const target = event.target.closest("button");
    if (!target || !this.contains(target)) return;
    if (target.dataset.view) { this.setView(target.dataset.view); return; }
    const action = target.dataset.action;
    const feedback = this.querySelector(".clab-feedback");
    if (action === "fit") this.send({ type: "clab-viewer:fit" });
    if (action === "source") { this.setView("split"); this.revealSource(); }
    if (action === "copy") {
      try {
        await navigator.clipboard.writeText(this.yaml);
        feedback.textContent = "YAML copied";
      } catch { feedback.textContent = "Select the YAML and copy it manually."; this.setView("yaml"); }
      clearTimeout(this.copyTimeout);
      this.copyTimeout = setTimeout(() => { feedback.textContent = ""; }, 3000);
    }
    if (action === "download") {
      const url = URL.createObjectURL(new Blob([this.yaml], { type: "application/yaml" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = this.getAttribute("filename") || "topology.clab.yml";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    if (action === "expand") {
      try {
        if (document.fullscreenElement === this) await document.exitFullscreen();
        else await this.requestFullscreen();
      } catch { feedback.textContent = "Full screen is unavailable in this browser."; }
    }
    if (action === "retry") {
      clearTimeout(this.loadTimeout);
      this.frame?.remove();
      this.frame = null;
      this.querySelector('.clab-loading button')?.remove();
      this.ensureViewer();
    }
  }

  onKeydown(event) {
    if (event.target.getAttribute("role") !== "tab") return;
    const tabs = [...this.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(event.target);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    this.setView(tabs[next].dataset.view);
    tabs[next].focus();
  }
}

/** The narrowest a pinned diagram gets, and the narrowest it leaves the text beside it. */
const PIN_MIN_WIDTH = 300;
const PIN_MAX_WIDTH = 900;
const PIN_MIN_TEXT = 400;
/** A pinned diagram keeps this distance from the edge of the page and from a header above it. */
const PIN_EDGE = 16;
/** The text at this share of the height the window shows of the page is where the reader is. */
const PIN_READING_LINE = 0.4;
/** What counts as one piece of text about the nodes it names. */
const PIN_BLOCKS = "p, li, dd, dt, td, th, blockquote, figcaption, summary, h1, h2, h3, h4, h5, h6";
const PIN_STYLES = ["--clab-surface", "--clab-raised", "--clab-border", "--clab-text", "--clab-muted", "--clab-accent", "--clab-font", "--clab-radius", "--clab-shadow"];
const PIN_STORE = "clab-pinned";
/** A browser may refuse storage, as in private windows: preferences then last as long as the page. */
const readStore = (storage) => {
  try { return JSON.parse(storage().getItem(PIN_STORE) ?? "{}") ?? {}; } catch { return {}; }
};
const writeStore = (storage, change) => {
  try { storage().setItem(PIN_STORE, JSON.stringify({ ...readStore(storage), ...change })); } catch { /* Not stored. */ }
};
const local = () => localStorage;
const session = () => sessionStorage;

/** A page this wide has room for a diagram that floats over it; a narrower one keeps the diagram in the text. */
const PIN_FLOAT_PAGE = "(min-width: 46rem)";
/** The sidebars of Zensical and Material for MkDocs that a diagram on that side of the text reaches. */
const PIN_SIDEBARS = { right: ".md-sidebar--secondary", left: ".md-sidebar--primary" };
/** A sidebar keeps at least this much of its height beside a diagram, or all of it when it is shorter. */
const PIN_SIDEBAR_ROOM = 128;
const yieldedSidebars = new Map();
const sidebarSizes = new WeakMap();
let viewportProbe = null;

/**
 * The part of the window that what is fixed to it is placed in. It leaves out a scrollbar, which
 * the width a document tells of itself does not always do.
 */
function fixedViewport() {
  if (!viewportProbe?.isConnected) {
    viewportProbe = document.createElement("div");
    viewportProbe.className = "clab-pin-probe";
    viewportProbe.setAttribute("aria-hidden", "true");
    document.body.append(viewportProbe);
  }
  return viewportProbe.getBoundingClientRect();
}

/** How tall the content of a sidebar is, whatever part of it the sidebar shows. */
function sidebarContent(sidebar) {
  const known = sidebarSizes.get(sidebar);
  if (known && performance.now() - known.at < 400) return known.height;
  let top = Infinity;
  let bottom = -Infinity;
  for (const item of sidebar.querySelectorAll("a, label, button, summary")) {
    const rect = item.getBoundingClientRect();
    if (!rect.height) continue;
    top = Math.min(top, rect.top);
    bottom = Math.max(bottom, rect.bottom);
  }
  // The items start below the padding and the title of the sidebar.
  const height = bottom > top ? bottom - top + 32 : sidebar.getBoundingClientRect().height;
  sidebarSizes.set(sidebar, { at: performance.now(), height });
  return height;
}

function releaseSidebar(sidebar) {
  delete sidebar.dataset.clabSidebar;
  sidebar.style.removeProperty("--clab-sidebar-shift");
  sidebar.style.removeProperty("--clab-sidebar-room");
  yieldedSidebars.delete(sidebar);
}

/**
 * Pages make room for a diagram pinned in their margin. `<html data-clab-pinned="right">` says
 * where one sits, and a sidebar the diagram covers gets out of its way: it goes on below the
 * diagram or ends above it, where that leaves it room, and hides where it does not.
 */
function syncPinnedDocument() {
  const sections = [...pinnedSections].filter((section) => section.overhangs);
  const sides = [...new Set(sections.map((section) => section.side))].sort();
  if (sides.length) document.documentElement.dataset.clabPinned = sides.join(" ");
  else delete document.documentElement.dataset.clabPinned;
  const covering = new Map();
  for (const section of sections) {
    if (!section.sidebar?.isConnected) continue;
    covering.set(section.sidebar, [...(covering.get(section.sidebar) ?? []), section.stack.getBoundingClientRect()]);
  }
  for (const sidebar of [...yieldedSidebars.keys()]) if (!covering.has(sidebar)) releaseSidebar(sidebar);
  for (const [sidebar, stacks] of covering) {
    const rect = sidebar.getBoundingClientRect();
    // Where the sidebar is when nothing moves it, and how far down its content shows.
    const top = rect.top - (yieldedSidebars.get(sidebar) ?? 0);
    const content = sidebarContent(sidebar);
    const bottom = Math.min(top + content, innerHeight);
    const over = stacks.filter((stack) => rect.width > 0 && stack.left < rect.right && stack.right > rect.left && stack.top < bottom && stack.bottom > top);
    if (!over.length) { releaseSidebar(sidebar); continue; }
    const need = Math.min(content, PIN_SIDEBAR_ROOM);
    const room = { below: innerHeight - over[0].bottom - 2 * PIN_EDGE, above: over[0].top - PIN_EDGE - top };
    // It takes the side with more room, and keeps the one it has while the other is not clearly
    // better: a sidebar that changes sides again and again is hard to read.
    const current = sidebar.dataset.clabSidebar;
    const other = current === "below" ? "above" : "below";
    let place = "hidden";
    if (over.length === 1) {
      if (room[current] >= need && room[current] + 48 >= room[other]) place = current;
      else if (Math.max(room.below, room.above) >= need) place = room.below >= room.above ? "below" : "above";
    }
    const shift = place === "below" ? Math.round(over[0].bottom + PIN_EDGE - top) : 0;
    sidebar.dataset.clabSidebar = place;
    sidebar.style.setProperty("--clab-sidebar-shift", `${shift}px`);
    sidebar.style.setProperty("--clab-sidebar-room", `${Math.round(room[place] ?? 0)}px`);
    yieldedSidebars.set(sidebar, shift);
  }
}

/**
 * A section of a page that keeps its topology beside the text while the reader scrolls. The
 * diagram shows which nodes the text at the reader's position is about, and a node name in the
 * text is a button that picks that node. The reader drags the diagram by its bar to have it float
 * anywhere over the page, and enlarges it for a closer look. On a narrow page the diagram stays
 * in the text and comes up from the bottom on request.
 */
export class ClabPinned extends HTMLElement {
  connectedCallback() {
    if (this.abort) return;
    this.abort = new AbortController();
    const { signal } = this.abort;
    pinnedSections.add(this);
    this.picked ??= [];
    this.followed ??= [];
    this.markers ??= [];
    this.refs ??= [];
    // An async script can upgrade the section before the parser has reached its diagram and text.
    this.contentObserver = new MutationObserver((records) => {
      if (!this.rail) this.setup();
      else if (records.some((record) => !this.rail.contains(record.target))) this.schedule("collect");
    });
    this.contentObserver.observe(this, { childList: true, subtree: true });
    this.addEventListener("click", (event) => this.onClick(event), { signal });
    this.addEventListener("keydown", (event) => this.onKeydown(event), { signal });
    // The large view and the drawer close from wherever the reader is on the page.
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (this.expanded) this.setExpanded(false);
      else this.closeDrawer();
    }, { signal });
    this.addEventListener("clab:loaded", () => { this.syncChrome(); this.collect(); }, { signal });
    this.addEventListener("clab:select", (event) => {
      if (event.target === this.topology) this.pick(event.detail.node ? [event.detail.node] : [], { toggle: false });
    }, { signal });
    window.addEventListener("resize", () => this.schedule("layout"), { signal });
    // Scrolling does not bubble: capture it, so a page that scrolls inside a container is followed too.
    window.addEventListener("scroll", () => { if (this.inView) this.schedule("track"); }, { signal, passive: true, capture: true });
    this.setup();
  }

  disconnectedCallback() {
    this.abort?.abort();
    this.abort = null;
    for (const observer of [this.contentObserver, this.sizeObserver, this.viewObserver, this.figureObserver]) observer?.disconnect();
    this.sizeObserver = null;
    this.figureObserver = null;
    this.inView = false;
    this.overhangs = false;
    clearTimeout(this.fitTimer);
    pinnedSections.delete(this);
    syncPinnedDocument();
    if (!pinnedSections.size) viewportProbe?.remove();
  }

  /** Runs once the diagram of the section is there, and again when the section returns to the page. */
  setup() {
    if (!this.rail) {
      const topology = this.querySelector("clab-topology");
      if (!topology) return;
      this.build(topology);
    }
    if (this.sizeObserver) return;
    // The border box keeps its width when the text gives room to the diagram.
    this.sizeObserver = new ResizeObserver(() => this.schedule("layout"));
    this.sizeObserver.observe(this, { box: "border-box" });
    this.viewObserver = new IntersectionObserver(([entry]) => this.setInView(entry.isIntersecting));
    this.viewObserver.observe(this);
    this.syncChrome();
    this.collect();
    this.layout();
  }

  build(topology) {
    this.topology = topology;
    this.side = this.getAttribute("side") === "left" ? "left" : "right";
    this.dataset.side = this.side;
    const index = [...document.querySelectorAll("clab-pinned")].indexOf(this);
    this.storeKey = `${location.pathname}#${this.id || index}`;
    const preferences = readStore(local);
    this.userWidth = Number.isFinite(preferences.width) ? preferences.width : null;
    this.follow = typeof preferences.follow === "boolean" ? preferences.follow : booleanOption(this, "follow", true);
    const visit = readStore(session);
    const collapsed = visit.collapsed?.[this.storeKey];
    this.collapsed = typeof collapsed === "boolean" ? collapsed : booleanOption(this, "collapsed", false);
    // Where the reader dropped the diagram: its distance from the edge of the window on its side, and from the top.
    const dropped = visit.float?.[this.storeKey];
    this.floating = Number.isFinite(dropped?.x) && Number.isFinite(dropped?.y) ? { x: dropped.x, y: dropped.y } : null;
    this.expanded = false;
    const id = `clab-pin-${++sequence}`;
    const label = this.getAttribute("label") || "Topology";
    this.rail = document.createElement("div");
    this.rail.className = "clab-pin-rail";
    // All author content is assigned through textContent, never innerHTML.
    this.rail.innerHTML = `
      <div class="clab-pin-backdrop" hidden></div>
      <div class="clab-pin-stack">
        <button class="clab-pin-handle" type="button" aria-controls="${id}">${icon("chevron")}<span></span></button>
        <div class="clab-pin-resize" role="separator" aria-orientation="vertical" aria-label="Diagram width" title="Drag to resize · double-click to reset" tabindex="0"></div>
        <div class="clab-pin-panel" id="${id}" role="complementary">
          <div class="clab-pin-bar">
            <span class="clab-pin-status"><span class="clab-pin-dot"></span><span class="clab-pin-names"></span></span>
            <button class="clab-pin-button" type="button" data-pin="clear" aria-label="Clear the selection" title="Clear the selection" hidden>${icon("close")}</button>
            <button class="clab-pin-button clab-pin-follow" type="button" data-pin="follow" title="Highlight the nodes the text is about">${icon("follow")}<span>Follow text</span></button>
            <button class="clab-pin-button" type="button" data-pin="fit" aria-label="Fit topology" title="Fit topology">${icon("fit")}</button>
            <button class="clab-pin-button" type="button" data-pin="dock" aria-label="Put the diagram back beside the text" title="Put the diagram back beside the text" hidden>${icon("dock")}</button>
            <button class="clab-pin-button" type="button" data-pin="expand" aria-pressed="false"></button>
            <button class="clab-pin-button" type="button" data-pin="close" aria-label="Close the diagram" title="Close the diagram">${icon("close")}</button>
          </div>
        </div>
      </div>
      <button class="clab-pin-fab" type="button" aria-controls="${id}" hidden>${icon("topology")}<span></span></button>`;
    this.stack = this.rail.querySelector(".clab-pin-stack");
    this.panel = this.rail.querySelector(".clab-pin-panel");
    this.separator = this.rail.querySelector(".clab-pin-resize");
    this.handle = this.rail.querySelector(".clab-pin-handle");
    this.fab = this.rail.querySelector(".clab-pin-fab");
    this.bar = this.rail.querySelector(".clab-pin-bar");
    this.backdrop = this.rail.querySelector(".clab-pin-backdrop");
    this.bar.title = "Drag to move the diagram · double-click to put it back";
    this.bar.addEventListener("pointerdown", (event) => this.onMoveStart(event));
    this.bar.addEventListener("dblclick", (event) => { if (!event.target.closest("button")) this.setFloating(null); });
    this.backdrop.addEventListener("click", () => this.setExpanded(false));
    this.panel.setAttribute("aria-label", label);
    this.handle.querySelector("span").textContent = label;
    this.fab.querySelector("span").textContent = label;
    this.separator.addEventListener("pointerdown", (event) => this.onResizeStart(event));
    this.separator.addEventListener("dblclick", () => this.setWidth(null));
    // The rail takes the place of the diagram, which moves into its panel.
    let figure = topology;
    while (figure.parentElement !== this) figure = figure.parentElement;
    figure.before(this.rail);
    this.panel.append(topology);
    if (figure !== topology && !figure.children.length && !figure.textContent.trim()) figure.hidden = true;
  }

  /**
   * On a narrow page the diagram sits in the text. While the reader sees a good part of it there,
   * below a header that stays on screen, it needs no button and no drawer.
   */
  watchFigure(header) {
    if (this.figureObserver && header === this.figureHeader) return;
    this.figureObserver?.disconnect();
    this.figureHeader = header;
    this.figureObserver = new IntersectionObserver(([entry]) => {
      this.figureVisible = entry.intersectionRatio >= 0.25;
      if (this.figureVisible) this.closeDrawer();
      this.update();
    }, { rootMargin: `-${header}px 0px 0px 0px`, threshold: [0, 0.25] });
    this.figureObserver.observe(this.rail);
  }

  /** Several changes in one frame, as while the page loads or the window is dragged, are handled once. */
  schedule(task) {
    this.pending ??= new Set();
    if (!this.pending.size) {
      requestAnimationFrame(() => {
        const tasks = this.pending;
        this.pending = new Set();
        if (!this.abort || !this.rail) return;
        for (const name of ["collect", "layout", "track"]) if (tasks.has(name)) this[name]();
      });
    }
    this.pending.add(task);
  }

  /** The panel, its handle and the node names in the text take the colors and the shape of the diagram. */
  syncChrome() {
    if (!this.rail) return;
    // A diagram that is not built yet tells its theme once it is: until then, ask the same way it does.
    this.topology.dataset.theme = theme(this.topology);
    const styles = getComputedStyle(this.topology);
    for (const name of PIN_STYLES) this.rail.style.setProperty(name, styles.getPropertyValue(name));
    this.rail.dataset.theme = this.topology.dataset.theme;
    this.style.setProperty("--clab-pin-accent", styles.getPropertyValue("--clab-accent"));
  }

  /**
   * Finds the node names in the text. Inline code that is exactly the name of a node, or that
   * name after an `@`, refers to it, and so does the title of a code block; `data-clab-node`
   * names the nodes of any other element. Each piece of text that names nodes, and each heading,
   * becomes a mark the reader scrolls past.
   */
  collect() {
    if (!this.rail) return;
    const names = new Set([...(this.getAttribute("nodes") ?? "").split(/\s+/), ...(this.topology.nodes ?? []).map((node) => node.id)].filter(Boolean));
    const auto = booleanOption(this, "auto-refs", true);
    const named = (text) => {
      const name = text.trim().replace(/^@/, "");
      return names.has(name) ? [name] : [];
    };
    const markers = new Map();
    const refs = new Set();
    for (const element of this.querySelectorAll(`h1, h2, h3, h4, h5, h6, [data-clab-node]${auto ? ", code, .filename, figcaption" : ""}`)) {
      if (this.rail.contains(element)) continue;
      const heading = /^H[1-6]$/.test(element.tagName);
      // A heading starts a new subject: without a node of its own it ends what the text above was about.
      if (heading && !markers.has(element)) markers.set(element, new Set());
      const title = !element.hasAttribute("data-clab-node") && element.matches(".filename, figcaption");
      let nodes = [];
      if (element.hasAttribute("data-clab-node")) nodes = element.dataset.clabNode.split(/[\s,]+/).filter((name) => names.has(name));
      else if (title || (element.tagName === "CODE" && !element.closest("pre, a[href]"))) nodes = named(element.textContent);
      if (!nodes.length) continue;
      const inline = title || (!heading && getComputedStyle(element).display.startsWith("inline"));
      if (inline) {
        refs.add(element);
        element.classList.add("clab-node-ref");
        element.dataset.clabRef = nodes.join(" ");
        element.tabIndex = 0;
        element.setAttribute("role", "button");
        if (!element.title || element.dataset.clabTitle) {
          element.dataset.clabTitle = "true";
          element.title = `Show ${nodes.join(", ")} in the topology`;
        }
      }
      // The title of a code block speaks for the block, a name in a sentence for its paragraph.
      let block = title ? (element.closest("figure, .highlight") ?? element.parentElement) : inline ? element.closest(PIN_BLOCKS) : element;
      if (!block || block === this || !this.contains(block)) block = element;
      if (!markers.has(block)) markers.set(block, new Set());
      for (const name of nodes) markers.get(block).add(name);
    }
    for (const element of this.refs) {
      if (refs.has(element)) continue;
      element.classList.remove("clab-node-ref");
      for (const attribute of ["data-clab-ref", "role", "tabindex", "aria-pressed"]) element.removeAttribute(attribute);
      if (element.dataset.clabTitle) { element.removeAttribute("title"); delete element.dataset.clabTitle; }
    }
    this.refs = [...refs];
    // Blocks contain one another, as a list item its paragraphs: the reader passes them in document order.
    this.markers = [...markers].map(([element, nodes]) => ({ element, nodes: [...nodes] }))
      .sort((a, b) => (a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    this.toggleAttribute("data-refs", this.markers.some((marker) => marker.nodes.length > 0));
    this.track();
    this.update();
  }

  /** The edges the diagram may reach to: those of the window, or of a container that would cut it off. */
  bounds() {
    let { left, right } = fixedViewport();
    for (let node = this.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      if (getComputedStyle(node).overflowX === "visible") continue;
      const rect = node.getBoundingClientRect();
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
    return { left, right };
  }

  /** The bottom of a header that stays on screen above the column of the diagram, or 0 without one. */
  headerBottom(x) {
    let bottom = 0;
    for (const element of document.elementsFromPoint(Math.min(Math.max(x, 0), innerWidth - 1), 1)) {
      if (this.contains(element)) continue;
      for (let node = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        const { position } = getComputedStyle(node);
        if (position !== "fixed" && position !== "sticky") continue;
        const rect = node.getBoundingClientRect();
        // A bar across the top of the window, not a sidebar or a dialog that reaches it as well.
        if (rect.bottom < innerHeight / 3) bottom = Math.max(bottom, rect.bottom);
        break;
      }
    }
    return bottom;
  }

  /**
   * Places the diagram. Beside the text it takes the free margin of the page first and only then
   * room from the text; `placement="inside"` leaves the margin alone and `placement="outside"`
   * the text. When neither leaves the text and the diagram their smallest width, the diagram
   * stays in the text. With `placement="float"`, and wherever the reader dropped it, the diagram
   * floats over the page and takes no room at all.
   */
  layout() {
    if (!this.rail || !this.abort) return;
    const gapValue = parseFloat(getComputedStyle(this).getPropertyValue("--clab-pin-gap"));
    const gap = Number.isFinite(gapValue) ? gapValue : 32;
    const placement = this.getAttribute("placement");
    const box = this.getBoundingClientRect();
    const bounds = this.bounds();
    const free = this.side === "right" ? bounds.right - box.right : box.left - bounds.left;
    const margin = placement === "inside" ? 0 : Math.max(0, free - PIN_EDGE);
    const max = Math.min(PIN_MAX_WIDTH, placement === "outside" ? margin - gap : box.width + margin - gap - PIN_MIN_TEXT);
    const floats = (this.floating !== null || placement === "float") && matchMedia(PIN_FLOAT_PAGE).matches;
    const side = !floats && max >= PIN_MIN_WIDTH && placement !== "float";
    try {
      const selector = this.getAttribute("sidebar");
      this.sidebar = selector === "none" ? null : document.querySelector(selector || PIN_SIDEBARS[this.side]);
      // A sidebar that lies over the page, as the navigation of a narrow window does, is not in the way.
      if (this.sidebar && getComputedStyle(this.sidebar).position === "fixed") this.sidebar = null;
    } catch { this.sidebar = null; }
    if (floats) {
      const view = fixedViewport();
      const preferred = this.userWidth ?? (Number(this.getAttribute("width")) || 420);
      const widest = Math.min(PIN_MAX_WIDTH, view.width - 2 * PIN_EDGE);
      this.width = Math.round(Math.min(widest, Math.max(PIN_MIN_WIDTH, preferred)));
      // It stays where the reader can take hold of it: on the page, and below a header.
      const x = Math.round(Math.min(view.width - this.width, Math.max(0, this.floating?.x ?? PIN_EDGE)));
      const header = Math.round(this.headerBottom(this.side === "right" ? view.right - x - this.width / 2 : view.left + x + this.width / 2));
      this.style.setProperty("--clab-pin-width", `${this.width}px`);
      this.style.setProperty("--clab-pin-y", `${header + PIN_EDGE}px`);
      this.style.setProperty("--clab-pin-float-x", `${x}px`);
      this.style.removeProperty("--clab-pin-borrow");
      if (this.floating) {
        const y = Math.round(Math.min(innerHeight - 56, Math.max(header, this.floating.y)));
        this.style.setProperty("--clab-pin-float-y", `${y}px`);
        this.dataset.anchor = "free";
        this.floatAt = { x, y };
      } else {
        this.style.removeProperty("--clab-pin-float-y");
        this.dataset.anchor = this.getAttribute("anchor") === "top" ? "top" : "bottom";
      }
      this.separator.setAttribute("aria-valuemin", String(PIN_MIN_WIDTH));
      this.separator.setAttribute("aria-valuemax", String(Math.round(widest)));
      this.separator.setAttribute("aria-valuenow", String(this.width));
      this.reach = 0;
      this.watchFigure(header);
    } else if (side) {
      const preferred = this.userWidth ?? (Number(this.getAttribute("width")) || Math.min(560, Math.max(420, margin - gap)));
      this.width = Math.round(Math.min(max, Math.max(PIN_MIN_WIDTH, preferred)));
      const borrow = this.collapsed ? 0 : Math.max(0, Math.round(this.width + gap - margin));
      this.style.setProperty("--clab-pin-width", `${this.width}px`);
      this.style.setProperty("--clab-pin-borrow", `${borrow}px`);
      this.separator.setAttribute("aria-valuemin", String(PIN_MIN_WIDTH));
      this.separator.setAttribute("aria-valuemax", String(Math.round(max)));
      this.separator.setAttribute("aria-valuenow", String(this.width));
      // How far the diagram reaches into the margin of the page, where the page may have to make room for it.
      this.reach = this.width - borrow;
      const column = this.side === "right" ? box.right - borrow + gap + this.width / 2 : box.left + borrow - gap - this.width / 2;
      const header = Math.round(this.headerBottom(column));
      this.style.setProperty("--clab-pin-y", `${header + PIN_EDGE}px`);
      this.watchFigure(header);
    } else {
      this.reach = 0;
      for (const name of ["--clab-pin-width", "--clab-pin-borrow", "--clab-pin-y"]) this.style.removeProperty(name);
      this.watchFigure(Math.round(this.headerBottom(box.left + box.width / 2)));
    }
    const layout = floats ? "float" : side ? "side" : "inline";
    if (!floats) {
      delete this.dataset.anchor;
      for (const name of ["--clab-pin-float-x", "--clab-pin-float-y"]) this.style.removeProperty(name);
    }
    if (this.dataset.layout !== layout) {
      this.dataset.layout = layout;
      this.closeDrawer();
    }
    this.toggleAttribute("data-collapsed", this.collapsed);
    this.update();
    this.track();
  }

  setInView(inView) {
    this.inView = inView;
    this.toggleAttribute("data-inview", inView);
    if (!inView) {
      this.setExpanded(false);
      this.closeDrawer();
    } else this.layout();
    this.update();
  }

  /** Which nodes the text at the reader's position is about: those of the last mark above it. */
  track() {
    if (!this.rail) return;
    // The diagram moves with the page where its section begins and ends: a sidebar it covers follows.
    if (this.overhangs || yieldedSidebars.size) syncPinnedDocument();
    let nodes = [];
    if (this.follow && this.inView) {
      // A header covers the top of the window and an open drawer its lower part: the reader is in between.
      const top = this.figureHeader ?? 0;
      const covered = this.dataset.drawer === "open" ? this.stack.getBoundingClientRect().height : 0;
      const line = top + (innerHeight - covered - top) * PIN_READING_LINE;
      for (const marker of this.markers) {
        const rect = marker.element.getBoundingClientRect();
        // Text that is not shown, as in a closed tab, is not read.
        if (!rect.width && !rect.height) continue;
        if (rect.top > line) break;
        nodes = marker.nodes;
      }
    }
    if (nodes.join(" ") === this.followed.join(" ")) return;
    this.followed = nodes;
    this.update();
  }

  /** A picked node stays in the spotlight, whatever the text is about, until it is let go of. */
  pick(nodes, { toggle = true, reveal = false } = {}) {
    const same = [...nodes].sort().join(" ") === [...this.picked].sort().join(" ");
    if (same && !toggle) return;
    this.picked = same ? [] : nodes;
    if (reveal && this.picked.length) this.reveal();
    this.update();
  }

  /** Brings the diagram on screen for a reader who asks for a node. */
  reveal() {
    if (this.dataset.layout !== "inline") this.setCollapsed(false);
    else if (!this.figureVisible) this.openDrawer();
  }

  setCollapsed(collapsed) {
    if (this.collapsed === collapsed) return;
    this.collapsed = collapsed;
    writeStore(session, { collapsed: { ...readStore(session).collapsed, [this.storeKey]: collapsed } });
    this.layout();
  }

  /** A width the reader chose is kept for every pinned diagram of the site; none returns to the automatic one. */
  setWidth(width) {
    this.userWidth = width;
    this.layout();
    if (width !== null) this.userWidth = this.width;
    writeStore(local, { width: this.userWidth ?? undefined });
  }

  /**
   * Lets the diagram float where the reader dropped it, for this visit, or puts it back: beside
   * the text, or in the corner a page that floats it gave it.
   */
  setFloating(position) {
    if (position === null && this.floating === null) return;
    this.floating = position;
    writeStore(session, { float: { ...readStore(session).float, [this.storeKey]: position ?? undefined } });
    this.layout();
  }

  /** The large view shows the diagram over the page, for a closer look at a topology that is small beside the text. */
  setExpanded(expanded) {
    if (!this.rail || this.expanded === expanded) return;
    const inText = this.dataset.layout === "inline" && this.dataset.drawer !== "open";
    // The diagram leaves the text for the large view: its place stays, so the text does not jump.
    if (expanded && inText) this.rail.style.minHeight = `${this.rail.offsetHeight}px`;
    this.expanded = expanded;
    this.toggleAttribute("data-expanded", expanded);
    this.backdrop.hidden = !expanded;
    if (!expanded && inText) this.rail.style.minHeight = "";
    this.update();
    // The canvas has another size now: show all of the topology in it.
    clearTimeout(this.fitTimer);
    this.fitTimer = setTimeout(() => this.topology.send({ type: "clab-viewer:fit" }), 140);
  }

  openDrawer() {
    if (this.dataset.layout !== "inline" || this.dataset.drawer === "open") return;
    // The diagram leaves the text for the drawer: its place stays, so the text does not jump.
    this.rail.style.minHeight = `${this.rail.offsetHeight}px`;
    const fromButton = document.activeElement === this.fab;
    this.dataset.drawer = "open";
    this.update();
    this.track();
    // The button that opened the drawer is gone: the keyboard goes on at the one that closes it.
    if (fromButton) this.rail.querySelector('[data-pin="close"]').focus({ preventScroll: true });
  }

  closeDrawer() {
    if (this.dataset.drawer !== "open") return;
    const fromDrawer = this.stack.contains(document.activeElement);
    delete this.dataset.drawer;
    if (!this.expanded) this.rail.style.minHeight = "";
    this.update();
    this.track();
    if (fromDrawer && !this.fab.hidden) this.fab.focus({ preventScroll: true });
  }

  /** Shows the state: the spotlight in the diagram, the names in the bar, and the buttons that apply. */
  update() {
    if (!this.rail) return;
    const nodes = this.picked.length ? this.picked : this.follow ? this.followed : [];
    const shown = nodes.join(" ");
    if (shown !== this.shown) {
      this.shown = shown;
      this.topology.highlight?.(nodes);
    }
    const status = this.rail.querySelector(".clab-pin-status");
    status.dataset.state = this.picked.length ? "picked" : nodes.length ? "followed" : "idle";
    const names = nodes.length > 3 ? `${nodes.slice(0, 3).join(", ")} +${nodes.length - 3}` : nodes.join(", ");
    status.querySelector(".clab-pin-names").textContent = names || this.topology.getAttribute("title") || "Network topology";
    status.title = nodes.join(", ");
    this.rail.querySelector('[data-pin="clear"]').hidden = !this.picked.length;
    this.rail.querySelector('[data-pin="follow"]').setAttribute("aria-pressed", String(this.follow));
    // A name is pressed while its nodes are the picked ones, wherever the reader picked them.
    const picked = [...this.picked].sort().join(" ");
    for (const ref of this.refs) {
      ref.setAttribute("aria-pressed", String(picked !== "" && ref.dataset.clabRef.split(" ").sort().join(" ") === picked));
    }
    const layout = this.dataset.layout;
    const action = this.collapsed ? "Show" : "Hide";
    this.handle.setAttribute("aria-expanded", String(!this.collapsed));
    this.handle.title = `${action} the diagram`;
    this.handle.setAttribute("aria-label", `${action} the diagram`);
    this.fab.hidden = layout !== "inline" || !this.inView || this.figureVisible !== false || this.dataset.drawer === "open" || this.expanded;
    // Only a diagram the reader moved away has a side of the text to go back to.
    this.rail.querySelector('[data-pin="dock"]').hidden = !(layout === "float" && this.floating && this.getAttribute("placement") !== "float") || this.expanded;
    const expand = this.rail.querySelector('[data-pin="expand"]');
    const size = this.expanded ? "Back to the small diagram" : "Enlarge the diagram";
    if (expand.title !== size) {
      expand.innerHTML = icon(this.expanded ? "shrink" : "expand");
      expand.title = size;
      expand.setAttribute("aria-label", size);
      expand.setAttribute("aria-pressed", String(this.expanded));
    }
    const overhangs = Boolean(layout === "side" && this.inView && !this.collapsed && !this.expanded && this.reach > 0);
    if (overhangs !== this.overhangs) {
      this.overhangs = overhangs;
      syncPinnedDocument();
    }
  }

  onClick(event) {
    const control = event.target.closest("[data-pin], .clab-pin-handle, .clab-pin-fab");
    if (control && this.rail?.contains(control)) {
      const action = control.dataset.pin;
      if (control === this.handle) this.setCollapsed(!this.collapsed);
      else if (control === this.fab) this.openDrawer();
      else if (action === "close") this.closeDrawer();
      else if (action === "clear") this.pick([]);
      else if (action === "fit") this.topology.send({ type: "clab-viewer:fit" });
      else if (action === "dock") this.setFloating(null);
      else if (action === "expand") this.setExpanded(!this.expanded);
      else if (action === "follow") {
        this.follow = !this.follow;
        writeStore(local, { follow: this.follow });
        this.track();
        this.update();
      }
      return;
    }
    const ref = event.target.closest(".clab-node-ref");
    if (ref && this.refs.includes(ref)) this.pick(ref.dataset.clabRef.split(" "), { reveal: true });
  }

  onKeydown(event) {
    if (event.target === this.separator) {
      // The edge that is dragged faces the text: moving it toward the text widens the diagram.
      const toText = this.side === "right" ? "ArrowLeft" : "ArrowRight";
      const fromText = this.side === "right" ? "ArrowRight" : "ArrowLeft";
      if (event.key !== toText && event.key !== fromText && event.key !== "Home") return;
      event.preventDefault();
      this.setWidth(event.key === "Home" ? null : this.width + (event.key === toText ? 24 : -24));
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && this.refs.includes(event.target)) {
      event.preventDefault();
      this.pick(event.target.dataset.clabRef.split(" "), { reveal: true });
    }
  }

  /**
   * The bar of the panel is its grip. Dragged, the diagram leaves the side of the text and floats
   * where it is dropped; the text gets back the room it gave.
   */
  onMoveStart(event) {
    if (event.button !== 0 || event.target.closest("button")) return;
    if (this.expanded || this.dataset.layout === "inline" || !matchMedia(PIN_FLOAT_PAGE).matches) return;
    const start = this.stack.getBoundingClientRect();
    const drag = new AbortController();
    let moved = false;
    this.bar.setPointerCapture(event.pointerId);
    this.bar.addEventListener("pointermove", (move) => {
      const dx = move.clientX - event.clientX;
      const dy = move.clientY - event.clientY;
      // A click on the bar, or a hand that is not quite still, moves nothing.
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      // The diagram is an iframe: it must not take the pointer while the panel is dragged across it.
      this.dataset.moving = "true";
      const left = start.left + dx;
      const view = fixedViewport();
      this.floating = { x: this.side === "right" ? view.right - left - start.width : left - view.left, y: start.top + dy };
      this.layout();
    }, { signal: drag.signal });
    const end = () => {
      drag.abort();
      delete this.dataset.moving;
      if (moved) this.setFloating(this.floatAt);
    };
    this.bar.addEventListener("pointerup", end, { signal: drag.signal });
    this.bar.addEventListener("pointercancel", end, { signal: drag.signal });
  }

  onResizeStart(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = this.width;
    const drag = new AbortController();
    this.separator.setPointerCapture(event.pointerId);
    // The diagram is an iframe: it must not take the pointer while its edge is dragged across it.
    this.dataset.resizing = "true";
    this.separator.addEventListener("pointermove", (move) => {
      this.userWidth = startWidth + (this.side === "right" ? startX - move.clientX : move.clientX - startX);
      this.layout();
    }, { signal: drag.signal });
    const end = () => {
      drag.abort();
      delete this.dataset.resizing;
      this.setWidth(this.width);
    };
    this.separator.addEventListener("pointerup", end, { signal: drag.signal });
    this.separator.addEventListener("pointercancel", end, { signal: drag.signal });
  }
}

window.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  for (const instance of instances) {
    if (event.source === instance.frame?.contentWindow && event.origin === instance.frameOrigin) {
      instance.receive(event.data);
      break;
    }
  }
});
document.addEventListener("fullscreenchange", () => {
  for (const instance of instances) {
    const button = instance.querySelector('[data-action="expand"]');
    const label = document.fullscreenElement === instance ? "Exit full screen" : "Expand example";
    button.setAttribute("aria-label", label);
    button.title = label;
  }
});
function syncThemes() {
  for (const instance of instances) {
    const nextTheme = theme(instance);
    instance.dataset.theme = nextTheme;
    if (instance.frame) instance.frame.style.colorScheme = nextTheme;
    instance.send({ type: "clab-viewer:theme", theme: nextTheme, appearance: instance.viewerOptions().appearance });
  }
  for (const section of pinnedSections) section.syncChrome();
}
function observeTheme() {
  new MutationObserver(syncThemes).observe(document.body, { attributes: true, attributeFilter: ["data-md-color-scheme"] });
  syncThemes();
}
if (document.body) observeTheme();
else document.addEventListener("DOMContentLoaded", observeTheme, { once: true });
systemTheme.addEventListener("change", syncThemes);

if (!customElements.get("clab-topology")) customElements.define("clab-topology", ClabTopology);
if (!customElements.get("clab-pinned")) customElements.define("clab-pinned", ClabPinned);
