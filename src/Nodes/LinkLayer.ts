import { Container, Graphics, Text, TextStyle } from "pixi.js";
import {
  createLink,
  CryptoNode,
  FirewallNode,
  IDSNode,
  RouterNode,
  ServerNode,
  SwitchNode,
  type Link,
  type NodeTypes,
} from "./Types";
import type { NodeLayer } from "./NodeLayer";
import { COLOR, NODE } from "../Config";

export class LinkLayer {
  readonly display = new Container();
  private links = new Map<string, Link>();
  private graphics = new Graphics();
  private labels = new Map<string, Text>();
  private nodeLayer: NodeLayer;
  private draggedNodeId: string | null = null;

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
      const label = this.labels.get(id);
      if (label) {
        label.destroy();
        this.labels.delete(id);
      }
      this.redraw();
    }
  }

  removeByNode(nodeId: string) {
    let changed = false;
    for (const [id, link] of this.links.entries()) {
      if (link.fromId === nodeId || link.toId === nodeId) {
        this.links.delete(id);
        const label = this.labels.get(id);
        if (label) {
          label.destroy();
          this.labels.delete(id);
        }
        changed = true;
      }
    }
    if (changed) this.redraw();
  }
  hasLink(fromId: string, toId: string): boolean {
    return Array.from(this.links.values()).some(
      (l) =>
        (l.fromId === fromId && l.toId === toId) ||
        (l.fromId === toId && l.toId === fromId),
    );
  }

  getNeighborCount(nodeId: string): number {
    return this.getNeighbors(nodeId).length;
  }
  exceedsMaxLength(
    nodeId: string,
    x: number,
    y: number,
    maxLength: number,
  ): boolean {
    for (const neighborId of this.getNeighbors(nodeId)) {
      const neighbor = this.nodeLayer.get(neighborId);
      if (!neighbor) continue;
      const dist = Math.hypot(neighbor.data.x - x, neighbor.data.y - y);
      if (dist > maxLength) return true;
    }
    return false;
  }

  setDraggedNode(nodeId: string | null) {
    if (this.draggedNodeId === nodeId) return;
    this.draggedNodeId = nodeId;
    this.redraw();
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
  // Method to find the best path using Dijkstra's algorithm, considering node load, type and router mode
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
      queue.sort(
        (a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity),
      );
      const currentId = queue.shift()!;

      if (visited.has(currentId)) continue;
      visited.add(currentId);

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
      const currentNode = this.nodeLayer.get(currentId);
      const routerMode =
        currentNode?.data instanceof RouterNode
          ? currentNode.data.routingMode
          : "balanced";

      for (const nextId of this.getNeighbors(currentId)) {
        if (visited.has(nextId)) continue;

        const nextNode = this.nodeLayer.get(nextId);
        if (!nextNode || nextNode.data.status !== "active") continue;

        const isGoal = isTarget(nextId);
        const type = nextNode.data.type;

        if (
          !isGoal &&
          (type === "server" || type === "client" || type === "external")
        ) {
          continue;
        }

        const cap = Math.max(1, nextNode.data.maxCapacity);
        const loadRatio = nextNode.data.currentLoad / cap;
        const overloadPenalty = nextNode.data.currentLoad >= cap ? 50 : 0;

        let stepCost: number;
        if (routerMode === "shortest") {
          stepCost = 1;
        } else if (routerMode === "secure") {
          const isSecurityNode =
            nextNode.data instanceof CryptoNode ||
            nextNode.data instanceof IDSNode ||
            nextNode.data instanceof FirewallNode;
          const baseCost = isSecurityNode
            ? 1
            : nextNode.data instanceof RouterNode ||
                nextNode.data instanceof SwitchNode
              ? 6
              : 20;
          stepCost = baseCost + loadRatio * 10 + overloadPenalty;
        } else {
          stepCost = 5 + loadRatio * 12 + overloadPenalty;
        }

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

  // Best server path (considering server role)
  findOptimalServerPath(
    startNodeId: string,
  ): { path: string[]; targetId: string } | null {
    const startNode = this.nodeLayer.get(startNodeId);
    if (!startNode) return null;

    const path = this.findBestPathDijkstra(startNodeId, (id) => {
      const node = this.nodeLayer.get(id);
      if (
        !node ||
        !(node.data instanceof ServerNode) ||
        node.data.status !== "active"
      ) {
        return false;
      }
      return node.data.acceptsFrom(startNode.data.type);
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

  findOptimalExternalPath(
    startNodeId: string,
  ): { path: string[]; targetId: string } | null {
    const path = this.findBestPathDijkstra(startNodeId, (id) => {
      const node = this.nodeLayer.get(id);
      return (
        !!node && node.data.type === "external" && node.data.status === "active"
      );
    });
    if (!path) return null;
    return { path, targetId: path[path.length - 1] };
  }

  findRandomTargetPath(
    startNodeId: string,
    targetTypes: NodeTypes[],
  ): { path: string[]; targetId: string } | null {
    const startNode = this.nodeLayer.get(startNodeId);
    if (!startNode) return null;

    const candidates = this.nodeLayer.getAll().filter((n) => {
      if (
        n.data.id === startNodeId ||
        n.data.status !== "active" ||
        !targetTypes.includes(n.data.type)
      ) {
        return false;
      }
      if (n.data instanceof ServerNode) {
        return n.data.acceptsFrom(startNode.data.type);
      }
      return true;
    });
    if (candidates.length === 0) return null;

    const shuffled = [...candidates].sort(() => Math.random() - 0.5);
    for (const candidate of shuffled) {
      const path = this.findLeastLoadedPath(candidate.data.id, startNodeId);
      if (path) return { path, targetId: candidate.data.id };
    }
    return null;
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

      if (fromNode && toNode) {
        const dx = toNode.data.x - fromNode.data.x;
        const dy = toNode.data.y - fromNode.data.y;
        const dist = Math.hypot(dx, dy);
        const isOver = dist > NODE.MAX_LINK_LENGTH;
        const lineColor = isOver ? COLOR.PACKET_MALICIOUS : COLOR.LINK_LINE;

        this.graphics
          .moveTo(fromNode.data.x, fromNode.data.y)
          .lineTo(toNode.data.x, toNode.data.y)
          .stroke({ color: lineColor, width: NODE.LINK_WIDTH });

        const showLabel =
          this.draggedNodeId !== null &&
          (link.fromId === this.draggedNodeId ||
            link.toId === this.draggedNodeId);

        let label = this.labels.get(link.id);
        if (showLabel) {
          if (!label) {
            label = new Text({
              text: "",
              style: new TextStyle({
                fontFamily: ["Cascadia Mono", "Cascadia Code", "monospace"],
                fontSize: 10,
                fill: 0xffffff,
              }),
            });
            label.anchor.set(0.5);
            this.labels.set(link.id, label);
            this.display.addChild(label);
          }

          label.visible = true;
          const nextText = `${Math.round(dist)}px`;
          if (label.text !== nextText) {
            label.text = nextText;
          }

          label.tint = isOver ? COLOR.PACKET_MALICIOUS : 0x94a3b8;
          label.alpha = isOver ? 1 : 0.85;

          // Угол линии с переворотом, чтобы текст никогда не был вверх ногами
          let angle = Math.atan2(dy, dx);
          if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
            angle += Math.PI;
          }

          const midX = (fromNode.data.x + toNode.data.x) / 2;
          const midY = (fromNode.data.y + toNode.data.y) / 2;
          label.x = midX + Math.sin(angle) * 10;
          label.y = midY - Math.cos(angle) * 10;
          label.rotation = angle;
        } else if (label) {
          label.visible = false;
        }
      }
    }
  }
}
