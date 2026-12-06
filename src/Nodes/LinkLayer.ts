import { Container, Graphics } from "pixi.js";
import { createLink, type Link } from "./Types";
import type { NodeLayer } from "./NodeLayer";
import { COLOR, NODE } from "../Config";

export class LinkLayer {
  readonly display = new Container();
  private links = new Map<string, Link>();
  private graphics = new Graphics();
  private nodeLayer: NodeLayer;

  // Initialize the LinkLayer with a reference to the NodeLayer for node position lookups
  constructor(nodeLayer: NodeLayer) {
    this.nodeLayer = nodeLayer;
    this.display.addChild(this.graphics);
  }

  add(fromId: string, toId: string) {
    // Check if a link already exists between the two nodes to prevent duplicates
    const exists = Array.from(this.links.values()).some(
      (l) =>
        (l.fromId === fromId && l.toId === toId) ||
        (l.fromId === toId && l.toId === fromId),
    );
    if (exists) return;

    // Create a new link and add it to the map
    const link = createLink(fromId, toId);
    this.links.set(link.id, link);
    this.redraw();
  }
  remove(id: string) {
    if (this.links.has(id)) {
      this.links.delete(id);
      this.redraw();
    }
  }
  removeByNode(nodeId: string) {
    let changed = false;
    for (const [id, link] of this.links.entries()) {
      if (link.fromId === nodeId || link.toId === nodeId) {
        this.links.delete(id);
        changed = true;
      }
    }
    if (changed) this.redraw();
  }
  hitTest(x: number, y: number): string | undefined {
    const clickRadius = 10;
    for (const [id, link] of this.links.entries()) {
      const fromNode = this.nodeLayer.get(link.fromId);
      const toNode = this.nodeLayer.get(link.toId);
      if (!fromNode || !toNode) continue;

      const x1 = fromNode.data.x,
        y1 = fromNode.data.y;
      const x2 = toNode.data.x,
        y2 = toNode.data.y;

      // Formula for distance from point to line segment
      const A = x - x1;
      const B = y - y1;
      const C = x2 - x1;
      const D = y2 - y1;

      const dot = A * C + B * D;
      const lenSq = C * C + D * D;
      let param = -1;
      if (lenSq !== 0) param = dot / lenSq;

      let xx, yy;
      if (param < 0) {
        xx = x1;
        yy = y1;
      } else if (param > 1) {
        xx = x2;
        yy = y2;
      } else {
        xx = x1 + param * C;
        yy = y1 + param * D;
      }

      const dx = x - xx;
      const dy = y - yy;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < clickRadius) return id;
    }
    return undefined;
  }

  // Get all links connected to a specific node
  private getNeighbors(nodeId: string): string[] {
    const result: string[] = [];
    for (const link of this.links.values()) {
      if (link.fromId === nodeId) result.push(link.toId);
      else if (link.toId === nodeId) result.push(link.fromId);
    }
    return result;
  }

  // Method to find the best path using Dijkstra's algorithm, considering node load and type
  private findBestPathDijkstra(
    startNodeId: string,
    isTarget: (nodeId: string) => boolean,
  ): string[] | null {
    const dist = new Map<string, number>();
    const prev = new Map<string, string>();
    const visited = new Set<string>();
    const queue: string[] = [startNodeId];

    dist.set(startNodeId, 0);

    while (queue.length > 0) {
      // tacking node with the smallest distance
      queue.sort(
        (a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity),
      );
      const currentId = queue.shift()!;

      if (visited.has(currentId)) continue;
      visited.add(currentId);

      // Found a target node, reconstruct the path
      if (currentId !== startNodeId && isTarget(currentId)) {
        const path: string[] = [];
        let curr: string | undefined = currentId;
        while (curr) {
          path.unshift(curr);
          curr = prev.get(curr);
        }
        return path;
      }

      const currentCost = dist.get(currentId) ?? Infinity;

      for (const nextId of this.getNeighbors(currentId)) {
        if (visited.has(nextId)) continue;

        const nextNode = this.nodeLayer.get(nextId);
        if (!nextNode || nextNode.data.status !== "active") continue;

        const isGoal = isTarget(nextId);
        const type = nextNode.data.type;

        // If not target, it can be transit node
        if (
          !isGoal &&
          (type === "server" || type === "client" || type === "external")
        ) {
          continue;
        }

        // Стоимость шага: 1 (за длину) + процент загруженности узла * 12
        const cap = Math.max(1, nextNode.data.maxCapacity);
        const loadRatio = nextNode.data.currentLoad / cap;
        const overloadPenalty = nextNode.data.currentLoad >= cap ? 50 : 0;
        const stepCost = 1 + loadRatio * 12 + overloadPenalty;

        const newCost = currentCost + stepCost;
        if (newCost < (dist.get(nextId) ?? Infinity)) {
          dist.set(nextId, newCost);
          prev.set(nextId, currentId);
          queue.push(nextId);
        }
      }
    }

    return null;
  }

  // Best server path
  findOptimalServerPath(
    startNodeId: string,
  ): { path: string[]; targetId: string } | null {
    const path = this.findBestPathDijkstra(startNodeId, (id) => {
      const node = this.nodeLayer.get(id);
      return (
        !!node && node.data.type === "server" && node.data.status === "active"
      );
    });
    if (!path) return null;
    return { path, targetId: path[path.length - 1] };
  }

  // Best way to specific node
  findLeastLoadedPath(
    targetNodeId: string,
    startNodeId: string,
  ): string[] | null {
    return this.findBestPathDijkstra(startNodeId, (id) => id === targetNodeId);
  }

  findPathTo(targetNodeId: string, startNodeId: string): string[] | null {
    return this.findLeastLoadedPath(targetNodeId, startNodeId);
  }
  // Redraw the links on the graphics layer based on the current node positions
  redraw() {
    this.graphics.clear();

    for (const link of this.links.values()) {
      const fromNode = this.nodeLayer.get(link.fromId);
      const toNode = this.nodeLayer.get(link.toId);

      // Only draw the link if both nodes exist
      if (fromNode && toNode) {
        this.graphics
          .moveTo(fromNode.data.x, fromNode.data.y)
          .lineTo(toNode.data.x, toNode.data.y)
          .stroke({ color: COLOR.LINK_LINE, width: NODE.LINK_WIDTH });
      }
    }
  }
}
