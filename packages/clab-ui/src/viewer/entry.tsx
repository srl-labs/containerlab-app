import type { Root } from "react-dom/client";
import type { ReactFlowInstance } from "@xyflow/react";

import { MAX_FIT_ZOOM } from "../components/canvas/fitView";
import { applyThemeVars } from "../theme/devTheme";
import { isViewerOptions, isViewerRuntime, resolveViewerOptions, type ViewerOptions } from "./options";
import type { ViewerLinkInfo, ViewerRuntime } from "./publicTypes";
import "./viewer.css";

import { mountViewer, setViewerAppearance, setViewerHighlight, setViewerRuntime, viewerNodeStates } from "./mountViewer";

// Standalone viewer bootstrap, intended to be served as a static page and embedded in an <iframe>.
// The host page sends the topology over postMessage; we render it read-only. A handshake is used so
// the host knows when to send: on load we post "clab-viewer:ready", then await "clab-viewer:render".
//
// Message in:  { type: "clab-viewer:render", yaml: string, annotations?: string, theme?: "light"|"dark", borderless?: boolean, runtime?: ViewerRuntime | null }
// Message in:  { type: "clab-viewer:runtime", runtime?: ViewerRuntime | null } replaces the state of the lab: null for a lab that is not deployed, nothing when it is not known
// Message in:  { type: "clab-viewer:highlight", nodes?: string[] } puts the spotlight on these nodes and the links between them, or all links of nodes not linked to each other, and fades the rest; no nodes end it
// Message out: { type: "clab-viewer:ready" }
// Message out: { type: "clab-viewer:select", id: string | null, link?: ViewerLinkInfo } the selected node or the selected link; neither when the selection is cleared
// Message out: { type: "clab-viewer:state", deployed: boolean, deployment: "deployed"|"undeployed"|"unknown", nodes: [...] } after the topology or its state is drawn
//
// For direct embedding/tests, set window.__CLAB_VIEWER__ = { yaml, annotations, theme } before load.
// For iframe embedding, any parent origin is allowed by default. Restrict it with either
// ?parentOrigin=https://host.example or window.__CLAB_VIEWER_ALLOWED_ORIGINS__ = ["https://..."].

interface RenderMessage {
  type: "clab-viewer:render";
  yaml: string;
  annotations?: string;
  theme?: "light" | "dark";
  borderless?: boolean;
  options?: ViewerOptions;
  /** Checked apart from the rest: a state that cannot be used is left out, the topology is still drawn. */
  runtime?: unknown;
}

interface ViewerWindow extends Window {
  __CLAB_VIEWER__?: RenderMessage;
  __CLAB_VIEWER_PARENT_ORIGIN__?: string;
  __CLAB_VIEWER_ALLOWED_ORIGINS__?: string[];
}

/** Whether the console already names a state that cannot be used. */
let runtimeIgnored = false;

/**
 * The state of the lab a host gave: that of the deployed lab, null for a lab the host says is
 * not deployed, or none when the host does not know. The state often comes from a URL, so one
 * that cannot be used is named in the console and left out instead of failing the topology. A
 * host asks its source again and again: the console names it once, until a state that can be
 * used arrives.
 */
function usableRuntime(value: unknown): ViewerRuntime | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || isViewerRuntime(value)) {
    runtimeIgnored = false;
    return value;
  }
  if (!runtimeIgnored) console.warn("[clab-viewer] Ignoring a lab state that is not { nodes: [{ name, state, ... }] }.");
  runtimeIgnored = true;
  return undefined;
}

function isRenderMessage(data: unknown): data is RenderMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "clab-viewer:render" &&
    typeof (data as { yaml?: unknown }).yaml === "string" &&
    ((data as { annotations?: unknown }).annotations === undefined || typeof (data as { annotations?: unknown }).annotations === "string") &&
    ((data as { theme?: unknown }).theme === undefined || ["light", "dark"].includes(String((data as { theme?: unknown }).theme))) &&
    ((data as { borderless?: unknown }).borderless === undefined || typeof (data as { borderless?: unknown }).borderless === "boolean") &&
    isViewerOptions((data as { options?: unknown }).options)
  );
}

function parseOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function getConfiguredParentOrigin(viewerWindow: ViewerWindow): string | null {
  const queryParentOrigin = new URLSearchParams(window.location.search).get("parentOrigin");
  return (
    parseOrigin(viewerWindow.__CLAB_VIEWER_PARENT_ORIGIN__) ??
    parseOrigin(queryParentOrigin)
  );
}

function getAllowedOrigins(
  viewerWindow: ViewerWindow,
  parentOrigin: string | null
): ReadonlySet<string> | null {
  const configured = viewerWindow.__CLAB_VIEWER_ALLOWED_ORIGINS__
    ?.map((origin) => parseOrigin(origin))
    .filter((origin): origin is string => origin !== null);
  if (configured && configured.length > 0) return new Set(configured);
  return parentOrigin === null ? null : new Set([parentOrigin]);
}

function isAllowedOrigin(allowedOrigins: ReadonlySet<string> | null, origin: string): boolean {
  return allowedOrigins === null || allowedOrigins.has(origin);
}

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

let root: Root | null = null;
let flow: ReactFlowInstance | null = null;
let fitPadding = 0.25;
const viewerWindow = window as ViewerWindow;
const parentOrigin = getConfiguredParentOrigin(viewerWindow);
const allowedOrigins = getAllowedOrigins(viewerWindow, parentOrigin);

function send(data: Record<string, unknown>): void {
  if (window.parent !== window) window.parent.postMessage(data, parentOrigin ?? "*");
}

function setTheme(theme: "light" | "dark"): void {
  applyThemeVars(theme);
  document.documentElement.dataset.clabTheme = theme;
}

function selectNode(id: string | null): void {
  document.documentElement.dataset.clabSelected = id ?? "";
  document.querySelectorAll(".react-flow__node").forEach((node) => {
    node.classList.toggle("clab-viewer-selected", node.getAttribute("data-id") === id);
  });
  send({ type: "clab-viewer:select", id });
}

/** A selected link follows the message that let go of the node; a link let go of needs none. */
function selectLink(link: ViewerLinkInfo | null): void {
  if (link) send({ type: "clab-viewer:select", id: null, link });
}

/** The embedding page shows node states in its own panels; tell it what the canvas shows. */
function sendState(): void {
  send({ type: "clab-viewer:state", ...viewerNodeStates() });
}

/** Replaces the state of the lab, or clears it when there is none that can be used. */
function applyRuntime(runtime: unknown): void {
  try {
    setViewerRuntime(usableRuntime(runtime));
    sendState();
  } catch (error) {
    renderError(error);
  }
}

function renderError(error: unknown): void {
  send({ type: "clab-viewer:error", message: error instanceof Error ? error.message : "Unable to render topology" });
}

function render(msg: Omit<RenderMessage, "type">): void {
  try {
    const options = resolveViewerOptions(msg.options, msg.borderless);
    fitPadding = options.fitPadding;
    document.documentElement.dataset.clabBorderless = String(msg.borderless === true);
    // A topology that cannot be drawn leaves no viewer behind to take the states that follow.
    root?.unmount();
    root = null;
    flow = null;
    root = mountViewer(container as Element, {
      yaml: msg.yaml,
      annotations: msg.annotations,
      theme: msg.theme,
      borderless: msg.borderless,
      runtime: usableRuntime(msg.runtime),
      viewerOptions: {
        ...options,
        onNodeSelect: selectNode,
        onLinkSelect: selectLink,
        onInit: (instance) => {
          flow = instance;
        }
      },
      onReady: (description) => {
        send({ type: "clab-viewer:loaded", ...description });
        sendState();
      },
      onError: renderError
    });
    setTheme(msg.theme ?? "dark");
  } catch (error) {
    renderError(error);
    // The page may still show the state of the topology this one replaced.
    sendState();
  }
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== window.parent || !isAllowedOrigin(allowedOrigins, event.origin)) return;
  if (isRenderMessage(event.data)) {
    render(event.data);
    return;
  }
  if (typeof event.data !== "object" || event.data === null) return;
  const message = event.data as { type?: string; theme?: string; id?: string; appearance?: ViewerOptions["appearance"]; runtime?: unknown; nodes?: unknown };
  if (message.type === "clab-viewer:theme" && (message.theme === "light" || message.theme === "dark")) {
    setTheme(message.theme);
    // The canvas is drawn with the new colors: link labels and icon frames follow the page too.
    if (message.appearance && isViewerOptions({ appearance: message.appearance })) setViewerAppearance(message.appearance);
  } else if (message.type === "clab-viewer:runtime") {
    applyRuntime(message.runtime);
  } else if (message.type === "clab-viewer:highlight") {
    // Names are matched against the topology: anything that is not one of its nodes is left out.
    setViewerHighlight(Array.isArray(message.nodes) ? message.nodes.filter((id): id is string => typeof id === "string") : null);
  } else if (message.type === "clab-viewer:fit") {
    void flow?.fitView({ padding: fitPadding, maxZoom: MAX_FIT_ZOOM, duration: 0 });
  } else if (message.type === "clab-viewer:focus" && typeof message.id === "string") {
    selectNode(message.id);
    void flow?.fitView({ nodes: [{ id: message.id }], padding: 1, maxZoom: 1.5 });
  }
});

// Split tabs and full screen change the iframe's dimensions without remounting the graph.
let resizeFrame = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => { void flow?.fitView({ padding: fitPadding, maxZoom: MAX_FIT_ZOOM, duration: 0 }); });
}).observe(container);

const injected = viewerWindow.__CLAB_VIEWER__;
if (injected && typeof injected.yaml === "string") {
  render(injected);
} else if (window.parent !== window) {
  window.parent.postMessage({ type: "clab-viewer:ready" }, parentOrigin ?? "*");
}
