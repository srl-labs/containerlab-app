// The node or link the pointer rests on, for the cards that show its details.
import { useEffect, useState, type RefObject } from "react";

/** How long the pointer rests on a node or link before its card shows. */
const SHOW_DELAY_MS = 450;
const NODE_CLASS = "react-flow__node-topology-node";
const TARGET_SELECTOR = `.${NODE_CLASS}, .react-flow__edge-topology-edge`;

/** What a card is placed beside: the node itself, or the point of a link the pointer rests on. */
export interface HoverAnchor {
  getBoundingClientRect: () => DOMRect;
}

export interface Hovered {
  kind: "node" | "link";
  id: string;
  anchor: HoverAnchor;
}

/** A link is long, so its card shows where the pointer rests rather than beside the whole line. */
function pointAnchor(x: number, y: number): HoverAnchor {
  return { getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) };
}

/** The node or link under the pointer, once it rested there; null while dragging, panning or zooming. */
export function useRestingTarget(canvasRef: RefObject<HTMLDivElement | null>, enabled: boolean): Hovered | null {
  const [hovered, setHovered] = useState<Hovered | null>(null);

  useEffect(() => {
    const container = canvasRef.current;
    if (!enabled || !container) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Element | null = null;
    const pointer = { x: 0, y: 0 };

    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
      pending = null;
    };
    const hide = () => {
      cancel();
      setHovered(null);
    };
    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const onOver = (event: PointerEvent) => {
      onMove(event);
      if (event.buttons !== 0 || !(event.target instanceof Element)) return;
      const element = event.target.closest(TARGET_SELECTOR);
      const id = element?.getAttribute("data-id");
      if (!element || id == null || id === "" || element === pending) return;
      cancel();
      pending = element;
      timer = setTimeout(() => {
        timer = undefined;
        if (!element.isConnected) return;
        setHovered(element.classList.contains(NODE_CLASS)
          ? { kind: "node", id, anchor: element }
          : { kind: "link", id, anchor: pointAnchor(pointer.x, pointer.y) });
      }, SHOW_DELAY_MS);
    };
    const onOut = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const element = event.target.closest(TARGET_SELECTOR);
      if (!element) return;
      // Moving between the parts of one node or link keeps its card.
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
      hide();
    };

    container.addEventListener("pointerover", onOver);
    container.addEventListener("pointermove", onMove, { passive: true });
    container.addEventListener("pointerout", onOut);
    container.addEventListener("pointerdown", hide, true);
    container.addEventListener("wheel", hide, { passive: true, capture: true });
    container.addEventListener("pointerleave", hide);
    return () => {
      cancel();
      setHovered(null);
      container.removeEventListener("pointerover", onOver);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerout", onOut);
      container.removeEventListener("pointerdown", hide, true);
      container.removeEventListener("wheel", hide, { capture: true });
      container.removeEventListener("pointerleave", hide);
    };
  }, [canvasRef, enabled]);

  return enabled ? hovered : null;
}
