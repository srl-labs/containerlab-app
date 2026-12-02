import type { ReactFlowInstance } from "@xyflow/react";
import { LINK_CURVATURE_RANGE } from "../components/canvas/elbowRouting";
import { isRecord } from "../core/utilities/typeHelpers";
import type { ViewerOptions as PublicViewerOptions, ViewerRuntime } from "./publicTypes";

export interface ViewerOptions extends PublicViewerOptions {
  onInit?: (instance: ReactFlowInstance) => void;
}

/** What a page turns on: each of these is off unless it is asked for. */
function optIns(options: ViewerOptions) {
  return {
    controls: options.controls ?? false,
    linkHover: options.linkHover ?? false,
    hoverCards: options.hoverCards ?? false,
    nodeDrag: options.nodeDrag ?? false
  };
}

export function resolveViewerOptions(options: ViewerOptions = {}, borderless = false) {
  const fitPadding = options.fitPadding ?? 0.25;
  return {
    ...options,
    ...optIns(options),
    background: options.background ?? (borderless ? "none" : "dots"),
    transparent: options.transparent ?? borderless,
    nodeLabels: options.nodeLabels ?? true,
    layout: options.layout ?? "force",
    zoomOnScroll: options.zoomOnScroll ?? true,
    panOnDrag: options.panOnDrag ?? true,
    fitPadding: Number.isFinite(fitPadding) ? Math.min(2, Math.max(0, fitPadding)) : 0.25
  };
}

function isFitPadding(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 2);
}

function isLinkCurvature(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= LINK_CURVATURE_RANGE.min && value <= LINK_CURVATURE_RANGE.max);
}

function isAppearance(value: unknown): boolean {
  return value === undefined || (isRecord(value) && Object.values(value).every(value => typeof value === "string"));
}

const CHOICES: Record<string, readonly string[]> = {
  background: ["dots", "lines", "none"],
  linkLabels: ["show-all", "on-select", "hide"],
  linkStyle: ["straight", "elbow", "curve"],
  layout: ["force", "auto"]
};

/** postMessage payloads are untrusted; validate options before touching the canvas. */
export function isViewerOptions(value: unknown): value is ViewerOptions | undefined {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  const options = value;
  for (const key of ["controls", "transparent", "nodeLabels", "linkHover", "hoverCards", "nodeDrag", "zoomOnScroll", "panOnDrag"]) {
    if (options[key] !== undefined && typeof options[key] !== "boolean") return false;
  }
  for (const [key, choices] of Object.entries(CHOICES)) {
    if (options[key] !== undefined && !choices.includes(String(options[key]))) return false;
  }
  return isFitPadding(options.fitPadding) && isLinkCurvature(options.linkCurvature) && isAppearance(options.appearance);
}

/** JSON has no `undefined`: a source writes `null` for a value it does not have. */
function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

/** The lab state arrives from the embedding page or a URL it names; validate it like the options. */
export function isViewerRuntime(value: unknown): value is ViewerRuntime {
  if (!isRecord(value) || !Array.isArray(value.nodes)) return false;
  return value.nodes.every((node: unknown) =>
    isRecord(node) && typeof node.name === "string" && typeof node.state === "string" &&
    isOptionalString(node.status) && isOptionalString(node.ipv4Address) && isOptionalString(node.ipv6Address) &&
    (node.interfaces === undefined || node.interfaces === null || (Array.isArray(node.interfaces) && node.interfaces.every((iface: unknown) =>
      isRecord(iface) && typeof iface.name === "string" && typeof iface.state === "string" && isOptionalString(iface.alias)
    )))
  );
}
