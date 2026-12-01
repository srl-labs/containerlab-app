// A card with a node's or link's details while the pointer rests on it (a global setting).
import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Popper from "@mui/material/Popper";

import { useLinkCreationContext } from "../../../stores/canvasStore";
import { useDeploymentState } from "../../../stores/topoViewerStore";
import { useHoverCardsEnabled } from "../useHoverCardsEnabled";

import { LinkHoverCardContent } from "./LinkHoverCardContent";
import { NodeHoverCardContent } from "./NodeHoverCardContent";
import { useLinkTrafficRecorder } from "./useLinkTrafficRecorder";
import { useRestingTarget } from "./useRestingTarget";

const CARD_WIDTH = { node: 260, link: 400 };
// Beside the node or pointer, or on its other side near the canvas edge.
const POPPER_MODIFIERS = [
  { name: "offset", options: { offset: [0, 14] } },
  { name: "flip", options: { fallbackPlacements: ["left-start", "bottom", "top"] } },
  { name: "preventOverflow", options: { padding: 8 } }
];

export default function CanvasHoverCard({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement | null> }) {
  const enabled = useHoverCardsEnabled();
  const { linkSourceNode } = useLinkCreationContext();
  const hovered = useRestingTarget(canvasRef, enabled && linkSourceNode === null);
  const deployed = useDeploymentState() === "deployed";
  useLinkTrafficRecorder(enabled && deployed);
  return (
    <Popper
      open={hovered !== null}
      anchorEl={hovered?.anchor}
      placement="right-start"
      modifiers={POPPER_MODIFIERS}
      sx={{ zIndex: 1300, pointerEvents: "none" }}
    >
      {hovered ? (
        <Paper
          elevation={6}
          data-testid={`${hovered.kind}-hover-card`}
          data-target-id={hovered.id}
          sx={{ width: CARD_WIDTH[hovered.kind], border: 1, borderColor: "divider" }}
        >
          <Box sx={{ p: 1.25 }}>
            {hovered.kind === "node"
              ? <NodeHoverCardContent nodeId={hovered.id} />
              : <LinkHoverCardContent edgeId={hovered.id} />}
          </Box>
        </Paper>
      ) : null}
    </Popper>
  );
}
