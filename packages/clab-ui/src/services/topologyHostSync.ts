/**
 * TopologyHost snapshot application helpers.
 */

import type { Node } from "@xyflow/react";

import type { TopologySnapshot } from "../core/types/messages";
import type { TopologySessionClient } from "../session/client";
import type {
  FreeTextAnnotation,
  FreeShapeAnnotation,
  TrafficRateAnnotation,
  ScriptButtonAnnotation,
  GroupStyleAnnotation,
  NodeAnnotation,
  NetworkNodeAnnotation,
  TopologyAnnotations
} from "../core/types/topology";
import type { TopoNode } from "../core/types/graph";
import {
  annotationsToNodes,
  applyGroupMembershipToNodes,
  isNonEmptyString,
  parseEndpointLabelOffset,
  parseLegacyGroupIdentity,
  pruneEdgeAnnotations,
  toFiniteNumber,
  toPosition
} from "../annotations";
import { AUTO_CREATED_TRAFFIC_RATE_LABEL } from "../annotations/constants";
import { useGraphStore } from "../stores/graphStore";
import { useTopoViewerStore } from "../stores/topoViewerStore";
import { syncEditHistory } from "../stores/editHistoryStore";
import type {
  LinkLabelMode,
  NonTelemetryLinkLabelMode,
  TopoViewerState
} from "../stores/topoViewerStore";
import { useCanvasStore } from "../stores/canvasStore";
import { applyForceLayout } from "../components/canvas/layout/forceLayout";
import {
  DEFAULT_NODE_BOX_SPACING,
  DEFAULT_NODE_STYLE,
  parseNodeBoxSpacing,
  parseNodeStyle
} from "../components/canvas/nodeBox";
import {
  DEFAULT_LINK_CURVATURE,
  DEFAULT_LINK_STYLE,
  parseLinkCurvature,
  parseLinkStyle
} from "../components/canvas/elbowRouting";
import {
  DEFAULT_MGMT_NETWORK_BADGE,
  parseMgmtNetworkBadgeMode
} from "../core/utilities/mgmtNetworks";
import { hasPresetPositions, normalizeLayoutableNodePositions } from "../components/canvas/layout/types";
import { snapToGrid } from "../utils/grid";
import {
  collectDummyNodeIds,
  markDummyEdgesHidden,
  markDummyNodesHidden
} from "../utils/graphQueryUtils";
import {
  clampTelemetryInterfaceSizePercent,
  clampTelemetryNodeSizePx
} from "../utils/telemetryInterfaceLabels";

import { enqueueHostCommand } from "./topologyHostQueue";

export interface ApplySnapshotOptions {
  /** If true, apply auto-layout when nodes have no preset positions */
  isInitialLoad?: boolean;
}

const LEGACY_GROUP_PADDING = 40;
const LEGACY_NODE_WIDTH = 100;
const LEGACY_NODE_HEIGHT = 100;
const DEFAULT_GROUP_WIDTH = 300;
const DEFAULT_GROUP_HEIGHT = 200;
const LEGACY_DEFAULT_MEDIA_TEXT_WIDTH = 120;
const LEGACY_MEDIA_TEXT_HEIGHT_RATIO = 0.62;
const LEGACY_MIN_MEDIA_TEXT_HEIGHT = 48;
type TelemetryStyle = NonNullable<NonNullable<TopologyAnnotations["viewerSettings"]>["style"]>;
const GRID_LINE_WIDTH_MIN = 0.00001;
const GRID_LINE_WIDTH_MAX = 2;
const STANDALONE_MARKDOWN_IMAGE_REGEX = /^\s*!\[[^\]]*\]\([^)]+\)\s*$/u;

function isStandaloneMarkdownImage(value: unknown): boolean {
  if (!isNonEmptyString(value)) return false;
  return STANDALONE_MARKDOWN_IMAGE_REGEX.test(value);
}

function inferLegacyMediaTextHeight(width: number): number {
  return Math.max(LEGACY_MIN_MEDIA_TEXT_HEIGHT, Math.round(width * LEGACY_MEDIA_TEXT_HEIGHT_RATIO));
}

function nodeBelongsToGroup(
  annotation: NodeAnnotation,
  groupId: string,
  groupName: string,
  groupLevel: string
): boolean {
  if (isNonEmptyString(annotation.groupId)) {
    return annotation.groupId === groupId;
  }
  if (!isNonEmptyString(annotation.group)) {
    return false;
  }
  if (annotation.group !== groupId && annotation.group !== groupName) {
    return false;
  }

  const nodeLevel = isNonEmptyString(annotation.level) ? annotation.level : "1";
  return nodeLevel === groupLevel;
}

function deriveLegacyGroupBounds(
  groupId: string,
  groupName: string,
  groupLevel: string,
  nodeAnnotations: NodeAnnotation[]
): { position: { x: number; y: number }; width: number; height: number } | undefined {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const annotation of nodeAnnotations) {
    if (!nodeBelongsToGroup(annotation, groupId, groupName, groupLevel)) continue;
    const position = toPosition(annotation.position);
    if (!position) continue;

    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + LEGACY_NODE_WIDTH);
    maxY = Math.max(maxY, position.y + LEGACY_NODE_HEIGHT);
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return undefined;
  }

  return {
    position: { x: minX - LEGACY_GROUP_PADDING, y: minY - LEGACY_GROUP_PADDING },
    width: Math.max(DEFAULT_GROUP_WIDTH, maxX - minX + LEGACY_GROUP_PADDING * 2),
    height: Math.max(DEFAULT_GROUP_HEIGHT, maxY - minY + LEGACY_GROUP_PADDING * 2)
  };
}

function normalizeFreeTextAnnotations(annotations: FreeTextAnnotation[]): FreeTextAnnotation[] {
  return annotations.map((annotation) => {
    const position = toPosition(annotation.position) ?? { x: 0, y: 0 };
    const width = toFiniteNumber(annotation.width);
    const height = toFiniteNumber(annotation.height);
    const isMedia = isStandaloneMarkdownImage(annotation.text);
    const mediaWidth = width ?? LEGACY_DEFAULT_MEDIA_TEXT_WIDTH;

    const normalizedWidth = isMedia ? mediaWidth : width;
    const normalizedHeight = isMedia ? (height ?? inferLegacyMediaTextHeight(mediaWidth)) : height;

    const normalizedAnnotation: FreeTextAnnotation = {
      ...annotation,
      position
    };
    if (normalizedWidth !== undefined) {
      normalizedAnnotation.width = normalizedWidth;
    } else {
      delete normalizedAnnotation.width;
    }
    if (normalizedHeight !== undefined) {
      normalizedAnnotation.height = normalizedHeight;
    } else {
      delete normalizedAnnotation.height;
    }

    return normalizedAnnotation;
  });
}

function normalizeFreeShapeAnnotations(annotations: FreeShapeAnnotation[]): FreeShapeAnnotation[] {
  return annotations.map((annotation) => {
    const normalizedEnd = toPosition(annotation.endPosition);
    return {
      ...annotation,
      position: toPosition(annotation.position) ?? { x: 0, y: 0 },
      endPosition: normalizedEnd
    };
  });
}

function normalizeTrafficRateModeValue(value: unknown): TrafficRateAnnotation["mode"] | undefined {
  if (value === "text") return "text";
  if (value === "chart" || value === "current") return "chart";
  return undefined;
}

function normalizeTrafficRateTextMetricValue(
  value: unknown
): TrafficRateAnnotation["textMetric"] | undefined {
  if (value === "combined" || value === "rx" || value === "tx") return value;
  return undefined;
}

function setOptionalTrafficRateField<K extends keyof TrafficRateAnnotation>(
  normalized: TrafficRateAnnotation,
  key: K,
  value: TrafficRateAnnotation[K] | undefined
): void {
  if (value === undefined) {
    delete normalized[key];
    return;
  }
  normalized[key] = value;
}

function normalizeTrafficRateShowLegend(
  annotation: TrafficRateAnnotation,
  normalized: TrafficRateAnnotation
): void {
  if (annotation.showLegend === false) {
    normalized.showLegend = false;
    return;
  }
  delete normalized.showLegend;
}

function normalizeTrafficRateAnnotation(annotation: TrafficRateAnnotation): TrafficRateAnnotation {
  const normalized: TrafficRateAnnotation = {
    ...annotation,
    position: toPosition(annotation.position) ?? { x: 0, y: 0 }
  };
  setOptionalTrafficRateField(normalized, "mode", normalizeTrafficRateModeValue(annotation.mode));
  setOptionalTrafficRateField(
    normalized,
    "textMetric",
    normalizeTrafficRateTextMetricValue(annotation.textMetric)
  );
  setOptionalTrafficRateField(normalized, "width", toFiniteNumber(annotation.width));
  setOptionalTrafficRateField(normalized, "height", toFiniteNumber(annotation.height));
  normalizeTrafficRateShowLegend(annotation, normalized);
  setOptionalTrafficRateField(
    normalized,
    "backgroundOpacity",
    toFiniteNumber(annotation.backgroundOpacity)
  );
  setOptionalTrafficRateField(normalized, "borderWidth", toFiniteNumber(annotation.borderWidth));
  setOptionalTrafficRateField(normalized, "borderRadius", toFiniteNumber(annotation.borderRadius));
  setOptionalTrafficRateField(normalized, "zIndex", toFiniteNumber(annotation.zIndex));
  return normalized;
}

function normalizeTrafficRateAnnotations(
  annotations: TrafficRateAnnotation[]
): TrafficRateAnnotation[] {
  return annotations.map((annotation) => normalizeTrafficRateAnnotation(annotation));
}

function resolveGroupIdentity(
  group: GroupStyleAnnotation,
  index: number
): { id: string; name: string; level: string } {
  const id = isNonEmptyString(group.id) ? group.id : `legacy-group-${index + 1}`;
  const identity = parseLegacyGroupIdentity(id);
  const name = isNonEmptyString(group.name) ? group.name : identity.name;
  const level = isNonEmptyString(group.level) ? group.level : identity.level;
  return { id, name, level };
}

function resolveGroupBounds(
  group: GroupStyleAnnotation,
  identity: { id: string; name: string; level: string },
  nodeAnnotations: NodeAnnotation[]
): { position: { x: number; y: number }; width: number; height: number } {
  const normalizedPosition = toPosition(group.position);
  const normalizedWidth = toFiniteNumber(group.width);
  const normalizedHeight = toFiniteNumber(group.height);

  if (
    normalizedPosition !== undefined &&
    normalizedWidth !== undefined &&
    normalizedHeight !== undefined
  ) {
    return {
      position: normalizedPosition,
      width: normalizedWidth,
      height: normalizedHeight
    };
  }

  const derivedBounds = deriveLegacyGroupBounds(
    identity.id,
    identity.name,
    identity.level,
    nodeAnnotations
  );

  return {
    position: normalizedPosition ?? derivedBounds?.position ?? { x: 0, y: 0 },
    width: normalizedWidth ?? derivedBounds?.width ?? DEFAULT_GROUP_WIDTH,
    height: normalizedHeight ?? derivedBounds?.height ?? DEFAULT_GROUP_HEIGHT
  };
}

function resolveGroupLabelColor(group: GroupStyleAnnotation): string | undefined {
  if (isNonEmptyString(group.labelColor)) {
    return group.labelColor;
  }
  const legacyColor = (group as Record<string, unknown>).color;
  return isNonEmptyString(legacyColor) ? legacyColor : undefined;
}

function normalizeGroupStyleAnnotation(
  group: GroupStyleAnnotation,
  index: number,
  nodeAnnotations: NodeAnnotation[]
): GroupStyleAnnotation {
  const identity = resolveGroupIdentity(group, index);
  const bounds = resolveGroupBounds(group, identity, nodeAnnotations);

  return {
    ...group,
    id: identity.id,
    name: identity.name,
    level: identity.level,
    position: bounds.position,
    width: bounds.width,
    height: bounds.height,
    labelColor: resolveGroupLabelColor(group)
  };
}

function normalizeGroupStyleAnnotations(
  groups: GroupStyleAnnotation[],
  nodeAnnotations: NodeAnnotation[]
): GroupStyleAnnotation[] {
  return groups.map((group, index) => normalizeGroupStyleAnnotation(group, index, nodeAnnotations));
}

function syncUndoRedo(snapshot: TopologySnapshot): void {
  useTopoViewerStore.getState().setInitialData({
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo
  });
  syncEditHistory(snapshot);
}

async function persistLayoutPositions(
  positions: Array<{ id: string; position: { x: number; y: number } }>,
  client: TopologySessionClient
): Promise<void> {
  if (positions.length === 0) return;
  try {
    const response = await enqueueHostCommand(() =>
      client.dispatchCommand({
        command: "savePositions",
        payload: positions,
        skipHistory: true
      }),
      client
    );
    if (response.type === "topology-host:ack") {
      if (response.snapshot) {
        client.setRevision(response.snapshot.revision);
        syncUndoRedo(response.snapshot);
      } else if (typeof response.revision === "number") {
        client.setRevision(response.revision);
      }
      return;
    }
    if (response.type === "topology-host:reject") {
      client.setRevision(response.snapshot.revision);
      syncUndoRedo(response.snapshot);
      return;
    }
    if (response.type === "topology-host:error") {
      throw new Error(response.error);
    }
  } catch (err) {
    console.error("[TopologyHost] Failed to persist layout positions", err);
  }
}

function buildMergedNodes(
  newNodes: TopoNode[],
  nodeAnnotations: NodeAnnotation[] | undefined,
  networkNodeAnnotations: NetworkNodeAnnotation[] | undefined,
  groupStyleAnnotations: GroupStyleAnnotation[],
  freeTextAnnotations: FreeTextAnnotation[],
  freeShapeAnnotations: FreeShapeAnnotation[],
  trafficRateAnnotations: TrafficRateAnnotation[],
  scriptButtonAnnotations: ScriptButtonAnnotation[]
): Node[] {
  const topoWithPositions = applyAnnotationPositionsToNodes(
    newNodes,
    nodeAnnotations,
    networkNodeAnnotations
  );
  const topoWithMembership = applyGroupMembershipToNodes(
    topoWithPositions,
    nodeAnnotations,
    groupStyleAnnotations
  );
  const topoWithGeoCoordinates = applyGeoCoordinatesToNodes(
    topoWithMembership,
    nodeAnnotations,
    networkNodeAnnotations
  );
  const annotationNodes = annotationsToNodes(
    freeTextAnnotations,
    freeShapeAnnotations,
    groupStyleAnnotations,
    trafficRateAnnotations,
    scriptButtonAnnotations
  );
  const mergedNodes = [...topoWithGeoCoordinates, ...annotationNodes];
  return Array.from(new Map(mergedNodes.map((n) => [n.id, n])).values());
}

function applyAnnotationPositionsToNodes(
  nodes: TopoNode[],
  nodeAnnotations: NodeAnnotation[] | undefined,
  networkNodeAnnotations: NetworkNodeAnnotation[] | undefined
): TopoNode[] {
  if (
    (!nodeAnnotations || nodeAnnotations.length === 0) &&
    (!networkNodeAnnotations || networkNodeAnnotations.length === 0)
  ) {
    return nodes;
  }

  const positionMap = new Map<string, { x: number; y: number }>();
  for (const annotation of nodeAnnotations ?? []) {
    const position = toPosition(annotation.position);
    if (position) positionMap.set(annotation.id, position);
  }
  for (const annotation of networkNodeAnnotations ?? []) {
    const position = toPosition(annotation.position);
    if (position) positionMap.set(annotation.id, position);
  }

  if (positionMap.size === 0) return nodes;

  let changed = false;
  const nextNodes = nodes.map((node) => {
    const position = positionMap.get(node.id);
    if (!position) return node;
    if (node.position.x === position.x && node.position.y === position.y) return node;
    changed = true;
    return { ...node, position };
  });

  return changed ? nextNodes : nodes;
}

function normalizeAnnotations(annotations?: TopologyAnnotations): Required<TopologyAnnotations> {
  const {
    freeTextAnnotations = [],
    freeShapeAnnotations = [],
    trafficRateAnnotations = [],
    scriptButtonAnnotations = [],
    groupStyleAnnotations = [],
    nodeAnnotations = [],
    networkNodeAnnotations = [],
    edgeAnnotations = [],
    aliasEndpointAnnotations = [],
    viewerSettings = {}
  } = annotations ?? {};

  const normalizedNodeAnnotations = nodeAnnotations;
  return {
    freeTextAnnotations: normalizeFreeTextAnnotations(freeTextAnnotations),
    freeShapeAnnotations: normalizeFreeShapeAnnotations(freeShapeAnnotations),
    trafficRateAnnotations: normalizeTrafficRateAnnotations(trafficRateAnnotations),
    scriptButtonAnnotations: scriptButtonAnnotations.map((annotation) => ({
      ...annotation,
      position: toPosition(annotation.position) ?? { x: 0, y: 0 }
    })),
    groupStyleAnnotations: normalizeGroupStyleAnnotations(
      groupStyleAnnotations,
      normalizedNodeAnnotations
    ),
    nodeAnnotations: normalizedNodeAnnotations,
    networkNodeAnnotations,
    edgeAnnotations,
    aliasEndpointAnnotations,
    viewerSettings
  };
}

function applyGeoCoordinatesToNodes(
  nodes: TopoNode[],
  nodeAnnotations: NodeAnnotation[] | undefined,
  networkNodeAnnotations: NetworkNodeAnnotation[] | undefined
): Node[] {
  if (
    (!nodeAnnotations || nodeAnnotations.length === 0) &&
    (!networkNodeAnnotations || networkNodeAnnotations.length === 0)
  ) {
    return nodes;
  }

  const geoMap = new Map<string, { lat: number; lng: number }>();
  for (const annotation of nodeAnnotations ?? []) {
    if (annotation.geoCoordinates) {
      geoMap.set(annotation.id, annotation.geoCoordinates);
    }
  }
  for (const annotation of networkNodeAnnotations ?? []) {
    if (annotation.geoCoordinates) {
      geoMap.set(annotation.id, annotation.geoCoordinates);
    }
  }

  if (geoMap.size === 0) return nodes;

  return nodes.map((node) => {
    const geo = geoMap.get(node.id);
    if (!geo) return node;
    const data = node.data;
    return {
      ...node,
      data: { ...data, geoCoordinates: geo }
    };
  });
}

function hasGeoCoordinates(annotations: Required<TopologyAnnotations>): boolean {
  return (
    annotations.nodeAnnotations.some((ann) => Boolean(ann.geoCoordinates)) ||
    annotations.networkNodeAnnotations.some((ann) => Boolean(ann.geoCoordinates))
  );
}

function parseLinkLabelMode(value: unknown): LinkLabelMode | null {
  if (
    value === "show-all" ||
    value === "on-select" ||
    value === "hide" ||
    value === "telemetry-style"
  ) {
    return value;
  }
  return null;
}

function parseNonTelemetryLinkLabelMode(value: unknown): NonTelemetryLinkLabelMode | null {
  if (value === "show-all" || value === "on-select" || value === "hide") {
    return value;
  }
  return null;
}

function parseTelemetryStyle(value: unknown): TelemetryStyle | null {
  if (value === "default" || value === "telemetry-style") {
    return value;
  }
  return null;
}

function parseGridStyle(value: unknown): "dotted" | "quadratic" | null {
  if (value === "dotted" || value === "quadratic") {
    return value;
  }
  return null;
}

function parseGridLineWidth(value: unknown): number | null {
  const parsed = toFiniteNumber(value);
  if (parsed === undefined) return null;
  return Math.min(GRID_LINE_WIDTH_MAX, Math.max(GRID_LINE_WIDTH_MIN, parsed));
}

function parseTelemetryNodeSizePx(value: unknown): number | null {
  const parsed = toFiniteNumber(value);
  if (parsed === undefined) return null;
  return clampTelemetryNodeSizePx(parsed);
}

function parseTelemetryInterfaceSizePercent(value: unknown): number | null {
  const parsed = toFiniteNumber(value);
  if (parsed === undefined) return null;
  return clampTelemetryInterfaceSizePercent(parsed);
}

function parseShowRateLabels(
  viewerSettings: Required<TopologyAnnotations>["viewerSettings"],
  trafficRateAnnotations: TrafficRateAnnotation[]
): boolean {
  if (
    trafficRateAnnotations.some(
      (annotation) => annotation.label === AUTO_CREATED_TRAFFIC_RATE_LABEL
    )
  ) {
    return true;
  }
  if (typeof viewerSettings.showRateLabels === "boolean") {
    return viewerSettings.showRateLabels;
  }
  return viewerSettings.autoCreateTrafficRateAnnotations === true;
}

function resolveLinkLabelModes(viewerSettings: Required<TopologyAnnotations>["viewerSettings"]): {
  resolvedLinkLabelMode: LinkLabelMode | null;
  resolvedLastNonTelemetryLinkLabelMode: NonTelemetryLinkLabelMode | null;
} {
  const telemetryStyle = parseTelemetryStyle(viewerSettings.style);
  const parsedLinkLabelMode = parseLinkLabelMode(viewerSettings.linkLabelMode);
  const parsedLastNonTelemetryLinkLabelMode = parseNonTelemetryLinkLabelMode(
    viewerSettings.lastNonTelemetryLinkLabelMode
  );
  const resolvedLastNonTelemetryLinkLabelMode =
    parsedLastNonTelemetryLinkLabelMode ??
    (parsedLinkLabelMode !== null && parsedLinkLabelMode !== "telemetry-style"
      ? parsedLinkLabelMode
      : null);

  const useTelemetryStyle =
    telemetryStyle === "telemetry-style" ||
    (telemetryStyle === null && parsedLinkLabelMode === "telemetry-style");
  if (useTelemetryStyle) {
    return {
      resolvedLinkLabelMode: "telemetry-style",
      resolvedLastNonTelemetryLinkLabelMode
    };
  }

  if (parsedLinkLabelMode !== null && parsedLinkLabelMode !== "telemetry-style") {
    return {
      resolvedLinkLabelMode: parsedLinkLabelMode,
      resolvedLastNonTelemetryLinkLabelMode
    };
  }

  if (resolvedLastNonTelemetryLinkLabelMode !== null) {
    return {
      resolvedLinkLabelMode: resolvedLastNonTelemetryLinkLabelMode,
      resolvedLastNonTelemetryLinkLabelMode
    };
  }

  return {
    resolvedLinkLabelMode: null,
    resolvedLastNonTelemetryLinkLabelMode
  };
}

function buildInitialTopoViewerData(
  snapshot: TopologySnapshot,
  edgeAnnotations: TopologyAnnotations["edgeAnnotations"],
  viewerSettings: Required<TopologyAnnotations>["viewerSettings"],
  trafficRateAnnotations: TrafficRateAnnotation[]
): Partial<TopoViewerState> {
  const offset = parseEndpointLabelOffset(viewerSettings.endpointLabelOffset);
  const { gridColor, gridBgColor } = viewerSettings;
  const gridLineWidth = parseGridLineWidth(viewerSettings.gridLineWidth);
  const gridStyle = parseGridStyle(viewerSettings.gridStyle);
  const nodeStyle = parseNodeStyle(viewerSettings.nodeStyle);
  const nodeBoxSpacing = parseNodeBoxSpacing(viewerSettings.nodeBoxSpacing);
  const linkStyle = parseLinkStyle(viewerSettings.linkStyle);
  const linkCurvature = parseLinkCurvature(viewerSettings.linkCurvature);
  const mgmtNetworkBadge = parseMgmtNetworkBadgeMode(viewerSettings.mgmtNetworkBadge);
  const telemetryNodeSizePx = parseTelemetryNodeSizePx(viewerSettings.telemetryNodeSizePx);
  const telemetryInterfaceSizePercent = parseTelemetryInterfaceSizePercent(
    viewerSettings.telemetryInterfaceSizePercent
  );
  const showRateLabels = parseShowRateLabels(viewerSettings, trafficRateAnnotations);
  const { resolvedLinkLabelMode, resolvedLastNonTelemetryLinkLabelMode } =
    resolveLinkLabelModes(viewerSettings);

  return {
    labName: snapshot.labName,
    mode: snapshot.mode,
    deploymentState: snapshot.deploymentState,
    // Only overwrite the dirty flag when the host actually knows it; hosts that
    // track sync state elsewhere (e.g. via dry-run apply) omit it from snapshots.
    ...(snapshot.dirty !== undefined ? { isDirty: snapshot.dirty } : {}),
    labSettings: snapshot.labSettings,
    topologyVariables: snapshot.variables,
    // Per topology: the next one opened is no template unless it says so.
    topologyTemplate: snapshot.template ?? null,
    yamlFileName: snapshot.yamlFileName,
    annotationsFileName: snapshot.annotationsFileName,
    yamlContent: snapshot.yamlContent,
    annotationsContent: snapshot.annotationsContent,
    guide: snapshot.guide ?? null,
    topologyScope: snapshot.history?.scope ?? "",
    documentRevision: snapshot.documentRevision ?? "",
    edgeAnnotations,
    ...(offset !== null ? { endpointLabelOffset: offset } : {}),
    ...(gridLineWidth !== null ? { gridLineWidth } : {}),
    ...(gridStyle !== null ? { gridStyle } : {}),
    gridColor: gridColor ?? null,
    gridBgColor: gridBgColor ?? null,
    // Per lab: a lab that does not set them shows the defaults, not the previous lab's look.
    nodeStyle: nodeStyle ?? DEFAULT_NODE_STYLE,
    nodeBoxSpacing: nodeBoxSpacing ?? DEFAULT_NODE_BOX_SPACING,
    linkStyle: linkStyle ?? DEFAULT_LINK_STYLE,
    linkCurvature: linkCurvature ?? DEFAULT_LINK_CURVATURE,
    mgmtNetworkBadge: mgmtNetworkBadge ?? DEFAULT_MGMT_NETWORK_BADGE,
    showNodeCpu: viewerSettings.showNodeCpu === true,
    ...(telemetryNodeSizePx !== null ? { telemetryNodeSizePx } : {}),
    ...(telemetryInterfaceSizePercent !== null ? { telemetryInterfaceSizePercent } : {}),
    showRateLabels,
    animateTraffic: viewerSettings.animateTraffic === true,
    showDummyLinks: viewerSettings.showDummyLinks !== false,
    showWaitFor: viewerSettings.showWaitFor === true,
    ...(resolvedLinkLabelMode !== null ? { linkLabelMode: resolvedLinkLabelMode } : {}),
    ...(resolvedLastNonTelemetryLinkLabelMode !== null
      ? { lastNonTelemetryLinkLabelMode: resolvedLastNonTelemetryLinkLabelMode }
      : {}),
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo
  };
}

/** Applies a snapshot; tells whether its nodes had no positions and were laid out here. */
export function applySnapshotToStores(
  snapshot: TopologySnapshot,
  options: ApplySnapshotOptions = {},
  client?: TopologySessionClient
): boolean {
  client?.setRevision(snapshot.revision);

  const annotations = normalizeAnnotations(snapshot.annotations);
  const edges = snapshot.edges;
  const nodes = snapshot.nodes;

  let mergedNodes = buildMergedNodes(
    nodes,
    annotations.nodeAnnotations,
    annotations.networkNodeAnnotations,
    annotations.groupStyleAnnotations,
    annotations.freeTextAnnotations,
    annotations.freeShapeAnnotations,
    annotations.trafficRateAnnotations,
    annotations.scriptButtonAnnotations
  );

  // Stamp dummy visibility before layout runs, so hidden dummies do not reserve space in
  // the auto-layout of a lab that has no stored positions yet.
  const showDummyLinks = annotations.viewerSettings.showDummyLinks !== false;
  const dummyNodeIds = collectDummyNodeIds(mergedNodes);
  mergedNodes = markDummyNodesHidden(mergedNodes, dummyNodeIds, showDummyLinks);
  const markedEdges = markDummyEdgesHidden(edges, dummyNodeIds, showDummyLinks);

  // Apply force layout when no preset positions exist and geo coordinates are not driving layout.
  // This handles the case when annotation.json doesn't exist or positions were cleared (e.g. undo).
  const needsLayout = !hasPresetPositions(mergedNodes) && !hasGeoCoordinates(annotations);
  if (needsLayout) {
    const layoutNodes = applyForceLayout(mergedNodes, markedEdges);
    const { nodes: snappedNodes, positions } = normalizeLayoutableNodePositions(
      layoutNodes,
      snapToGrid
    );
    mergedNodes = snappedNodes;
    if (client) void persistLayoutPositions(positions, client);
  }

  const cleanedEdgeAnnotations = pruneEdgeAnnotations(annotations.edgeAnnotations, edges);

  const graphStore = useGraphStore.getState();
  graphStore.setGraph(mergedNodes, markedEdges);

  const initialData = buildInitialTopoViewerData(
    snapshot,
    cleanedEdgeAnnotations,
    annotations.viewerSettings,
    annotations.trafficRateAnnotations
  );
  useTopoViewerStore.getState().setInitialData(initialData);
  syncEditHistory(snapshot);

  if (options.isInitialLoad === true) {
    useCanvasStore.getState().requestFitView();
  }
  return needsLayout;
}
