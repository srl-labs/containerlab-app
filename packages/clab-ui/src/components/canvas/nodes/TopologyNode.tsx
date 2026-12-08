/**
 * TopologyNode - Custom React Flow node for network devices (router, switch, etc.)
 * Performance optimized: CSS hover, reduced handles, memoized styles
 */
import React, { useMemo, memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

import type { TopologyNodeData } from "../types";
import { SELECTION_COLOR, DEFAULT_ICON_COLOR } from "../types";
import { getRoleIcon } from "../../../core/types/graph";
import { generateEncodedSVG } from "../../../icons/SvgGenerator";
import { useCanvasIconInk } from "../../../icons/iconInk";
import {
  useLinkCreationContext,
  useNodeRenderConfig,
  useNodeBoxAppearance,
  useIsHoveredLinkEnd,
  useIsOutsideSpotlight
} from "../../../stores/canvasStore";
import {
  useCustomIcons,
  useDeploymentState,
  useNodeBoxSpacing,
  useNodeStyle,
  useTopoViewerStore
} from "../../../stores/topoViewerStore";
import { getCustomIconMap, getCustomIconUrl } from "../../../utils/iconUtils";
import { clampTelemetryNodeSizePx } from "../../../utils/telemetryInterfaceLabels";

import {
  buildNodeLabelStyle,
  HIDDEN_HANDLE_STYLE,
  getNodeBadgeState,
  getNodeBootingAnimationDelay,
  getNodeDirectionRotation,
  getNodeRuntimeIconOpacity,
  getNodeRuntimeBadgeState,
  spotlightFadeStyle
} from "./nodeStyles";
import { NodeBox, useNodeBoxLabel } from "./NodeBox";
import { NodeCpuBadge } from "./NodeCpuBadge";
import { NodeMgmtNetworkBadge } from "./NodeMgmtNetworkBadge";
import { isNodeBooting, useNodeReadiness } from "./useNodeReadiness";

const RuntimeBadge = React.lazy(() => import("./NodeRuntimeBadge"));

const FALLBACK_NODE_DATA: TopologyNodeData = {
  label: "",
  role: "default"
};

function getContainerName(extraData: Record<string, unknown> | undefined): string | undefined {
  const longname = extraData?.longname;
  return typeof longname === "string" && longname.length > 0 ? longname : undefined;
}

function isTopologyNodeData(value: unknown): value is TopologyNodeData {
  if (typeof value !== "object" || value === null) return false;
  const label: unknown = Reflect.get(value, "label");
  const role: unknown = Reflect.get(value, "role");
  return typeof label === "string" && typeof role === "string";
}

// Constant styles extracted outside component to avoid recreation on every render
const CONTAINER_STYLE_BASE: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  position: "relative",
  overflow: "visible"
};

const CONTAINER_STYLE_LINK_TARGET: React.CSSProperties = {
  ...CONTAINER_STYLE_BASE,
  cursor: "crosshair"
};

const ICON_STYLE_BASE: React.CSSProperties = {
  position: "relative",
  flexShrink: 0,
  backgroundSize: "cover",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat"
};

// Selection styles - use outline to avoid layout shift
const SELECTED_OUTLINE = `2px solid ${SELECTION_COLOR}`;
// Both ends of the hovered link glow so the link reads from node to node
const LINK_END_GLOW = `0 0 12px 4px ${SELECTION_COLOR}88`;
// Hover highlight for link creation uses CSS :hover (see topology-node-icon.link-target:hover in CSS)

/**
 * TopologyNode component renders network device nodes with SVG icons
 */
const TopologyNodeComponent: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = isTopologyNodeData(data) ? data : FALLBACK_NODE_DATA;
  const {
    label,
    role,
    iconColor,
    iconCornerRadius,
    state,
    labelPosition,
    direction,
    labelBackgroundColor
  } = nodeData;
  const { linkSourceNode } = useLinkCreationContext();
  const { suppressLabels, suppressRuntimeBadges } = useNodeRenderConfig();
  const customIcons = useCustomIcons();
  const iconInk = useCanvasIconInk(useTopoViewerStore((state) => state.gridBgColor));
  const deploymentState = useDeploymentState();
  const isBoxed = useNodeStyle() === "boxed";
  const isLinkEnd = useIsHoveredLinkEnd(id);
  const isFaded = useIsOutsideSpotlight(id);
  const iconSize = useTopoViewerStore((state) =>
    clampTelemetryNodeSizePx(state.telemetryNodeSizePx)
  );
  const nodeBoxSpacing = useNodeBoxSpacing();
  const box = useNodeBoxAppearance(id, nodeData.box);
  const boxLabel = useNodeBoxLabel(label, iconSize, isBoxed && !suppressLabels, nodeBoxSpacing);
  const cpuBadgeBox = useMemo(
    () => (isBoxed ? { iconSize, spacing: nodeBoxSpacing, appearance: box } : undefined),
    [isBoxed, iconSize, nodeBoxSpacing, box]
  );
  const cpuBadgeLabelBackground =
    typeof labelBackgroundColor === "string" ? labelBackgroundColor.trim() || undefined : undefined;
  // Direction only applies to the icon style; boxed nodes keep the icon upright.
  const directionRotation = isBoxed ? 0 : getNodeDirectionRotation(direction);

  // Check if this node is a valid link target (in link creation mode)
  const isLinkTarget = linkSourceNode !== null;

  // Build custom icon map for efficient lookup
  const customIconMap = useMemo(() => getCustomIconMap(customIcons), [customIcons]);

  // Generate the icon URL - check custom icons first, then built-in
  const iconUrl = useMemo(() => {
    // Check if role matches a custom icon
    const customDataUri = customIconMap.get(role);
    if (customDataUri !== undefined && customDataUri.length > 0) {
      return getCustomIconUrl(customDataUri, iconColor);
    }
    // Fall back to built-in SVG icons
    const color = iconColor ?? DEFAULT_ICON_COLOR;
    return generateEncodedSVG(getRoleIcon(role), color, iconInk);
  }, [role, iconColor, customIconMap, iconInk]);

  const runtimeBadgeState = getNodeRuntimeBadgeState(deploymentState, state);
  const runtimeIconOpacity = getNodeRuntimeIconOpacity(runtimeBadgeState);
  const readiness = useNodeReadiness(id, nodeData);
  const booting = isNodeBooting(readiness);
  const badgeState = getNodeBadgeState(runtimeBadgeState, readiness);

  // Build icon style with dynamic properties
  const iconStyle = useMemo((): React.CSSProperties => {
    const style: React.CSSProperties = {
      ...ICON_STYLE_BASE,
      width: iconSize,
      height: iconSize,
      backgroundImage: `url(${iconUrl})`,
      borderRadius: typeof iconCornerRadius === "number" ? `${iconCornerRadius}px` : 4,
      transform: directionRotation !== 0 ? `rotate(${directionRotation}deg)` : undefined,
      opacity: runtimeIconOpacity,
      transition: "opacity 120ms ease-in-out",
      // Use outline for selection - doesn't affect layout. The box shows it in the boxed style.
      outline: (selected || isLinkEnd) && !isBoxed ? SELECTED_OUTLINE : "none",
      outlineOffset: 1
    };

    if (isLinkEnd && !isBoxed) {
      style.boxShadow = LINK_END_GLOW;
    }

    if (booting) {
      style.animationDelay = getNodeBootingAnimationDelay(id);
    }

    return style;
  }, [
    id,
    iconUrl,
    iconCornerRadius,
    directionRotation,
    runtimeIconOpacity,
    selected,
    isLinkEnd,
    isBoxed,
    iconSize,
    booting
  ]);

  // Container style based on link target mode
  const containerStyle = useMemo(
    (): React.CSSProperties => ({
      ...(isLinkTarget ? CONTAINER_STYLE_LINK_TARGET : CONTAINER_STYLE_BASE),
      ...spotlightFadeStyle(isFaded),
      width: iconSize,
      height: iconSize
    }),
    [isLinkTarget, isFaded, iconSize]
  );

  // Build class names for CSS-based hover effects and the booting pulse
  const iconClassName = [
    "topology-node-icon",
    isLinkTarget ? "link-target" : undefined,
    booting ? "node-booting" : undefined,
    readiness === "unhealthy" ? "node-unhealthy" : undefined
  ]
    .filter(Boolean)
    .join(" ");

  const labelStyle = useMemo(
    () =>
      buildNodeLabelStyle({
        position: labelPosition,
        direction,
        backgroundColor: labelBackgroundColor,
        iconSize,
        fontSize: "0.7rem",
        maxWidth: 110
      }),
    [labelPosition, direction, labelBackgroundColor, iconSize]
  );

  return (
    <div
      style={containerStyle}
      className={isBoxed ? "topology-node topology-node-boxed" : "topology-node"}
      title={isBoxed ? boxLabel.title : undefined}
      data-readiness={readiness}
    >
      {/* Single source and target handles for edge connections.
          The floating edge style calculates actual connection points dynamically,
          so we only need one handle per type. */}
      <Handle
        type="source"
        position={Position.Bottom}
        id="source"
        style={HIDDEN_HANDLE_STYLE}
        isConnectable={false}
      />
      <Handle
        type="target"
        position={Position.Top}
        id="target"
        style={HIDDEN_HANDLE_STYLE}
        isConnectable={false}
      />

      {isBoxed && (
        <NodeBox
          className="topology-node-box"
          iconSize={iconSize}
          spacing={nodeBoxSpacing}
          labelText={suppressLabels ? undefined : boxLabel.text}
          labelRef={boxLabel.labelRef}
          appearance={box}
          selected={selected}
          highlighted={isLinkEnd}
        />
      )}

      {/* Node icon - hover effect for link creation handled via CSS */}
      <div style={iconStyle} className={iconClassName} />
      <NodeMgmtNetworkBadge extraData={nodeData.extraData} />
      {!suppressRuntimeBadges && (
        <>
          <React.Suspense fallback={null}>
            <RuntimeBadge state={badgeState} />
          </React.Suspense>
          <NodeCpuBadge
            nodeId={id}
            containerName={getContainerName(nodeData.extraData)}
            box={cpuBadgeBox}
            labelBackground={cpuBadgeLabelBackground}
          />
        </>
      )}

      {/* Node label */}
      {!suppressLabels && !isBoxed && (
        <div style={labelStyle} className="topology-node-label">
          {label}
        </div>
      )}
    </div>
  );
};

function areTopologyNodePropsEqual(prev: NodeProps, next: NodeProps): boolean {
  return prev.id === next.id && prev.data === next.data && prev.selected === next.selected;
}

// Memoize to prevent unnecessary re-renders
export const TopologyNode = memo(TopologyNodeComponent, areTopologyNodePropsEqual);
