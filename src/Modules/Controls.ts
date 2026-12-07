import type { Application } from "pixi.js";
import type { CanvasRenderer } from "./Canvas";
import type { ToolMode } from "../main";
import { GRID, NODE } from "../Config";
import type { NodeView } from "../Nodes/NodeView";
import { ExternalNode } from "../Nodes/Types";

export function installCameraControls(
  app: Application,
  scene: CanvasRenderer,
  getMode: () => ToolMode,
  onChange: () => void,
  onConnect: (fromId: string, toId: string) => void,
  onSelectNode: (id: string | null) => void,
  onDeleteNode: (nodeId: string, screenX: number, screenY: number) => void,
  onAlert: (
    msg: string,
    screenX: number,
    screenY: number,
    type: "error" | "warning" | "success",
  ) => void,
): { dispose: () => void; resetSelection: () => void } {
  const canvas = app.canvas as HTMLCanvasElement;
  const camera = scene.camera;

  let draggingCamera = false;
  let draggingNode: NodeView | null = null;
  let hasDraggedNode = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let selectedNode: NodeView | null = null;
  let lastX = 0;
  let lastY = 0;

  // Multi-touch pinch state
  const activePointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist: number | null = null;

  const GRID_SNAP = GRID.SPACING;

  // for connect mode, we need to remember the first selected node
  let firstSelectedNodeId: string | null = null;

  const resetSelection = () => {
    if (firstSelectedNodeId) {
      const prevNode = scene.nodes.get(firstSelectedNodeId);
      if (prevNode) prevNode.alpha = 1;
      firstSelectedNodeId = null;
    }
  };

  const getPinchState = () => {
    const pts = Array.from(activePointers.values());
    const p1 = pts[0];
    const p2 = pts[1];
    return {
      dist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // If two fingers are down, we don't want to drag nodes or the camera, we want to pinch-zoom
    if (activePointers.size === 2) {
      if (draggingNode) {
        draggingNode.data.x = dragStartX;
        draggingNode.data.y = dragStartY;
        draggingNode.x = dragStartX;
        draggingNode.y = dragStartY;
        draggingNode = null;
        hasDraggedNode = false;
        scene.links.setDraggedNode(null);
      }
      draggingCamera = false;
      lastPinchDist = getPinchState().dist;
      return;
    }

    if (activePointers.size > 2) return;

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const worldPos = camera.screenToWorld(
      sx,
      sy,
      app.screen.width,
      app.screen.height,
    );
    const clickedNode = scene.nodes.hitTest(worldPos.x, worldPos.y);

    if (getMode() === "connect") {
      if (clickedNode) {
        if (clickedNode.data.status == "installing") {
          onAlert("Нельзя во время установки!", e.clientX, e.clientY, "error");
          return;
        } else if (clickedNode.data.status == "awaiting_config") {
          onAlert(
            "Устройство еще не настроено!",
            e.clientX,
            e.clientY,
            "warning",
          );
          return;
        }

        if (!firstSelectedNodeId) {
          firstSelectedNodeId = clickedNode.data.id;
          clickedNode.alpha = 0.5;
        } else if (firstSelectedNodeId !== clickedNode.data.id) {
          onConnect(firstSelectedNodeId, clickedNode.data.id);
          const prevNode = scene.nodes.get(firstSelectedNodeId);
          if (prevNode) prevNode.alpha = 1;
          firstSelectedNodeId = null;
        }
      } else {
        resetSelection();
      }
      return;
    }

    // PAN MODE
    if (getMode() === "pan") {
      if (clickedNode) {
        if (selectedNode && selectedNode !== clickedNode) {
          selectedNode.setSelected(false);
        }
        selectedNode = clickedNode;
        selectedNode.setSelected(true);
        onSelectNode(clickedNode.data.id);

        draggingNode = clickedNode;
        hasDraggedNode = false;
        dragStartX = clickedNode.data.x;
        dragStartY = clickedNode.data.y;
        lastX = e.clientX;
        lastY = e.clientY;
        scene.nodes.display.addChild(clickedNode);
        canvas.style.cursor = "move";
      } else {
        if (selectedNode) {
          selectedNode.setSelected(false);
          selectedNode = null;
          onSelectNode(null);
        }
        draggingCamera = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.style.cursor = "grabbing";
      }
    }
  };

  const onMove = (e: PointerEvent) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Pinch-to-zoom
    if (activePointers.size === 2) {
      const pinch = getPinchState();
      if (lastPinchDist !== null && lastPinchDist > 0 && pinch.dist > 0) {
        const rect = canvas.getBoundingClientRect();
        const sx = pinch.midX - rect.left;
        const sy = pinch.midY - rect.top;
        const viewW = app.screen.width;
        const viewH = app.screen.height;
        const cx = viewW / 2;
        const cy = viewH / 2;

        const before = camera.screenToWorld(sx, sy, viewW, viewH);
        const factor = pinch.dist / lastPinchDist;
        camera.zoom = Math.min(
          camera.maxZoom,
          Math.max(camera.minZoom, camera.zoom * factor),
        );
        camera.x = before.x - (sx - cx) / camera.zoom;
        camera.y = before.y - (sy - cy) / camera.zoom;

        onChange();
      }
      lastPinchDist = pinch.dist;
      return;
    }

    if (draggingCamera) {
      camera.x -= (e.clientX - lastX) / camera.zoom;
      camera.y -= (e.clientY - lastY) / camera.zoom;
      lastX = e.clientX;
      lastY = e.clientY;
      onChange();
    } else if (draggingNode) {
      const dx = (e.clientX - lastX) / camera.zoom;
      const dy = (e.clientY - lastY) / camera.zoom;

      if (!hasDraggedNode && (dx !== 0 || dy !== 0)) {
        hasDraggedNode = true;
        scene.links.setDraggedNode(draggingNode.data.id);
      }
      draggingNode.data.x += dx;
      draggingNode.data.y += dy;
      draggingNode.x = draggingNode.data.x;
      draggingNode.y = draggingNode.data.y;

      lastX = e.clientX;
      lastY = e.clientY;
      scene.links.redraw();
      if (selectedNode === draggingNode) {
        onSelectNode(draggingNode.data.id);
      }
    }
  };

  const onUp = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      lastPinchDist = null;
    }

    if (draggingNode) {
      let snappedX = Math.round(draggingNode.data.x / GRID_SNAP) * GRID_SNAP;
      let snappedY = Math.round(draggingNode.data.y / GRID_SNAP) * GRID_SNAP;

      // If the snapped position exceeds the max link length, we need to find a valid position
      if (
        scene.links.exceedsMaxLength(
          draggingNode.data.id,
          snappedX,
          snappedY,
          NODE.MAX_LINK_LENGTH,
        )
      ) {
        let low = 0;
        let high = 1;
        for (let i = 0; i < 14; i++) {
          const mid = (low + high) / 2;
          const testX = dragStartX + (snappedX - dragStartX) * mid;
          const testY = dragStartY + (snappedY - dragStartY) * mid;
          if (
            scene.links.exceedsMaxLength(
              draggingNode.data.id,
              testX,
              testY,
              NODE.MAX_LINK_LENGTH,
            )
          ) {
            high = mid;
          } else {
            low = mid;
          }
        }

        const boundX = dragStartX + (snappedX - dragStartX) * low;
        const boundY = dragStartY + (snappedY - dragStartY) * low;
        const baseGridX = Math.round(boundX / GRID_SNAP) * GRID_SNAP;
        const baseGridY = Math.round(boundY / GRID_SNAP) * GRID_SNAP;

        const candidates: { x: number; y: number; distToTarget: number }[] = [];
        for (let gx = -2; gx <= 2; gx++) {
          for (let gy = -2; gy <= 2; gy++) {
            const cx = baseGridX + gx * GRID_SNAP;
            const cy = baseGridY + gy * GRID_SNAP;
            candidates.push({
              x: cx,
              y: cy,
              distToTarget: Math.hypot(cx - snappedX, cy - snappedY),
            });
          }
        }
        candidates.sort((a, b) => a.distToTarget - b.distToTarget);

        const best = candidates.find(
          (c) =>
            !scene.links.exceedsMaxLength(
              draggingNode!.data.id,
              c.x,
              c.y,
              NODE.MAX_LINK_LENGTH,
            ) &&
            !scene.nodes
              .getAll()
              .some(
                (n) =>
                  n !== draggingNode && n.data.x === c.x && n.data.y === c.y,
              ),
        );

        if (best) {
          snappedX = best.x;
          snappedY = best.y;
        } else {
          snappedX = dragStartX;
          snappedY = dragStartY;
        }

        onAlert(
          `Макс. длина кабеля: ${NODE.MAX_LINK_LENGTH}px`,
          e.clientX,
          e.clientY,
          "warning",
        );
      } else {
        // Looking for a free space to snap to avoid overlapping
        let isOccupied = true;
        while (isOccupied) {
          isOccupied = scene.nodes
            .getAll()
            .some(
              (n) =>
                n !== draggingNode &&
                n.data.x === snappedX &&
                n.data.y === snappedY,
            );
          if (isOccupied) {
            snappedX += GRID_SNAP;
            snappedY += GRID_SNAP;
          }
        }
      }

      draggingNode.data.x = snappedX;
      draggingNode.data.y = snappedY;
      draggingNode.x = snappedX;
      draggingNode.y = snappedY;
      hasDraggedNode = false;
      scene.links.setDraggedNode(null);
      draggingNode = null;
    }

    if (activePointers.size === 0) {
      draggingCamera = false;
    }
    canvas.style.cursor = getMode() === "pan" ? "grab" : "crosshair";
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPos = camera.screenToWorld(
      sx,
      sy,
      app.screen.width,
      app.screen.height,
    );

    const clickedNode = scene.nodes.hitTest(worldPos.x, worldPos.y);
    if (clickedNode) {
      // Preventing deletion of internet node
      if (clickedNode.data instanceof ExternalNode) {
        onAlert(
          "Интернет нельзя удалить, это внешняя среда!",
          e.clientX,
          e.clientY,
          "error",
        );
        return;
      }

      if (selectedNode === clickedNode) {
        selectedNode = null;
        onSelectNode(null);
      }
      // deletion callback
      onDeleteNode(clickedNode.data.id, e.clientX, e.clientY);
      scene.links.removeByNode(clickedNode.data.id);
      scene.nodes.remove(clickedNode.data.id);
      return;
    }

    const clickedLinkId = scene.links.hitTest(worldPos.x, worldPos.y);
    if (clickedLinkId) {
      scene.links.remove(clickedLinkId);
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const viewW = app.screen.width;
    const viewH = app.screen.height;
    const cx = viewW / 2,
      cy = viewH / 2;

    const before = camera.screenToWorld(sx, sy, viewW, viewH);
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    camera.zoom = Math.min(
      camera.maxZoom,
      Math.max(camera.minZoom, camera.zoom * factor),
    );
    camera.x = before.x - (sx - cx) / camera.zoom;
    camera.y = before.y - (sy - cy) / camera.zoom;

    onChange();
  };

  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.style.cursor = getMode() === "pan" ? "grab" : "crosshair";

  const dispose = () => {
    canvas.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("contextmenu", onContextMenu);
    canvas.removeEventListener("wheel", onWheel);
  };
  return { dispose, resetSelection };
}
