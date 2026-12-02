// The hover card of the read-only viewer: what the editor's card tells about a node or a link,
// without the usage and traffic a lab host reports. It is plain markup styled by viewer.css, so
// the viewer needs neither the editor's theme nor its component library for it.
import React, { useLayoutEffect, useRef, useState } from "react";

import { LINK_STATE_LABELS, linkHoverEndpoints, linkHoverState } from "../components/canvas/hover-card/linkHoverDetails";
import { NOT_DEPLOYED_LABEL, READINESS_LABELS } from "../components/canvas/hover-card/nodeHoverState";
import { useRestingTarget, type HoverAnchor } from "../components/canvas/hover-card/useRestingTarget";
import { extractNodeDisplayProps } from "../components/canvas/nodes/nodeDisplayProps";
import { useNodeReadiness } from "../components/canvas/nodes/useNodeReadiness";
import { useGraphStore } from "../stores/graphStore";
import { useDeploymentState } from "../stores/topoViewerStore";

/** Space between the card and what it is about, and between the card and the edge of the window. */
const CARD_GAP = 14;
const EDGE_GAP = 8;

interface Size {
  width: number;
  height: number;
}

/**
 * Where the card goes: beside its anchor, on the other side when it does not fit there, and
 * always inside the window.
 */
export function placeHoverCard(anchor: { left: number; right: number; top: number }, card: Size, viewport: Size): { left: number; top: number } {
  const fitsRight = anchor.right + CARD_GAP + card.width <= viewport.width - EDGE_GAP;
  const fitsLeft = anchor.left - CARD_GAP - card.width >= EDGE_GAP;
  const beside = fitsRight || !fitsLeft ? anchor.right + CARD_GAP : anchor.left - CARD_GAP - card.width;
  return {
    left: Math.max(EDGE_GAP, Math.min(beside, viewport.width - EDGE_GAP - card.width)),
    top: Math.max(EDGE_GAP, Math.min(anchor.top, viewport.height - EDGE_GAP - card.height))
  };
}

/** What the card is set beside. The box of a boxed node is wider than the node itself. */
function anchorRect(anchor: HoverAnchor): { left: number; right: number; top: number } {
  const node = anchor.getBoundingClientRect();
  const box = anchor instanceof Element ? anchor.querySelector(".topology-node-box")?.getBoundingClientRect() : undefined;
  if (box === undefined) return node;
  return { left: Math.min(node.left, box.left), right: Math.max(node.right, box.right), top: Math.min(node.top, box.top) };
}

/** The name of what the card is about and, when the state of the lab is known, its state. */
function Title({ title, state, testId }: { title: string; state?: { value: string; label: string }; testId: string }) {
  return (
    <div className="clab-viewer-hover-card-title">
      <span className="clab-viewer-hover-card-name" title={title}>{title}</span>
      {state !== undefined && (
        <span className="clab-viewer-hover-card-state" data-testid={testId} data-state={state.value}>{state.label}</span>
      )}
    </div>
  );
}

/** A row with one value, or with one for each end of a link; nothing when there is no value. */
function Row({ label, values, mono, testId }: { label: string; values: string[]; mono?: boolean; testId: string }) {
  if (values.every(value => value === "")) return null;
  return (
    <>
      <dt>{label}</dt>
      {values.map((value, index) => (
        <dd key={index} className={mono === true ? "clab-viewer-hover-card-mono" : undefined} title={value} data-testid={values.length > 1 ? `${testId}-${index === 0 ? "a" : "b"}` : testId}>
          {value || "–"}
        </dd>
      ))}
    </>
  );
}

function NodeCard({ id }: { id: string }) {
  const data = useGraphStore(state => state.nodes.find(node => node.id === id)?.data);
  const readiness = useNodeReadiness(id, data);
  const stateKnown = useDeploymentState() !== "unknown";
  if (!data) return null;
  const { nodeName, kind, image, mgmtIpv4, mgmtIpv6 } = extractNodeDisplayProps({ ...data, id });
  const deployed = readiness !== undefined;
  const state = { value: readiness ?? "undeployed", label: readiness ? READINESS_LABELS[readiness] : NOT_DEPLOYED_LABEL };
  return (
    <>
      <Title title={nodeName} state={stateKnown ? state : undefined} testId="node-hover-card-state" />
      <dl>
        <Row label="Kind" values={[kind]} testId="node-hover-card-kind" />
        <Row label="Image" values={[image]} mono testId="node-hover-card-image" />
        {deployed && <Row label="IPv4" values={[mgmtIpv4]} mono testId="node-hover-card-ipv4" />}
        {deployed && <Row label="IPv6" values={[mgmtIpv6]} mono testId="node-hover-card-ipv6" />}
      </dl>
    </>
  );
}

function LinkCard({ id }: { id: string }) {
  const edge = useGraphStore(state => state.edges.find(candidate => candidate.id === id));
  const deployment = useDeploymentState();
  if (!edge) return null;
  const ends = linkHoverEndpoints(edge);
  const linkState = deployment === "deployed" ? linkHoverState(ends) : undefined;
  const state = { value: linkState ?? "undeployed", label: linkState ? LINK_STATE_LABELS[linkState] : NOT_DEPLOYED_LABEL };
  return (
    <>
      <Title title={`${ends[0].node} ⟷ ${ends[1].node}`} state={deployment === "unknown" ? undefined : state} testId="link-hover-card-state" />
      <dl className="clab-viewer-hover-card-ends">
        <Row label="Node" values={ends.map(end => end.node)} testId="link-hover-card-node" />
        <Row label="Interface" values={ends.map(end => end.interface)} mono testId="link-hover-card-interface" />
        {deployment === "deployed" && <Row label="State" values={ends.map(end => end.state)} testId="link-hover-card-interface-state" />}
      </dl>
    </>
  );
}

export default function ViewerHoverCard({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement | null> }) {
  const hovered = useRestingTarget(canvasRef, true);
  const card = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  // The card is measured where nobody sees it, then shown where it fits. What it tells may
  // change while it shows, and its size with it: it is placed again whenever that happens.
  useLayoutEffect(() => {
    const element = card.current;
    if (hovered === null || element === null) {
      setPosition(null);
      return undefined;
    }
    const place = (): void => {
      setPosition(placeHoverCard(
        anchorRect(hovered.anchor),
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight }
      ));
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(element);
    return () => resized.disconnect();
  }, [hovered]);

  if (hovered === null) return null;
  return (
    <div
      ref={card}
      role="tooltip"
      className="clab-viewer-hover-card"
      data-testid={`${hovered.kind}-hover-card`}
      data-target-id={hovered.id}
      style={position ?? { visibility: "hidden" }}
    >
      {hovered.kind === "node" ? <NodeCard id={hovered.id} /> : <LinkCard id={hovered.id} />}
    </div>
  );
}
