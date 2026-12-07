import { Container, Graphics } from "pixi.js";
import {
  createPacket,
  type Packet,
  type BaseNode,
  CryptoNode,
  IDSNode,
} from "./Types";
import type { NodeLayer } from "./NodeLayer";
import { COLOR, PACKET } from "../Config";

export class PacketLayer {
  readonly display = new Container();
  private packets = new Map<string, Packet>();
  private views = new Map<string, Graphics>();
  private nodeLayer: NodeLayer;

  // Packet Speed in ppm
  private readonly speed = PACKET.SPEED; // Pixels per millisecond

  // Packet arriva callback
  public onPacketArrive?: (packet: Packet) => void;
  public onPacketBlocked?: (packet: Packet) => void;
  public onServerReceiveRequest?: (packet: Packet) => void;
  public onThreatDetected?: (packet: Packet, idsNode: BaseNode) => void;

  constructor(nodeLayer: NodeLayer) {
    this.nodeLayer = nodeLayer;
  }

  spawn(
    path: string[],
    type: "data" | "malicious",
    sourceId: string,
    targetId: string,
    isResponse: boolean = false,
    isEncrypted: boolean = false,
    isStealth: boolean = false,
  ) {
    if (path.length < 2) return;

    const fromNode = this.nodeLayer.get(path[0]);
    const toNode = this.nodeLayer.get(path[1]);
    if (!fromNode || !toNode) return;

    const packet = createPacket(path, type, sourceId, targetId, isResponse);
    packet.isEncrypted = isEncrypted; // Flag
    packet.isStealth = isStealth;
    this.packets.set(packet.id, packet);

    const view = new Graphics();
    this.updatePacketVisual(packet, view);

    this.views.set(packet.id, view);
    this.display.addChild(view);
    this.updateViewPosition(packet, view);
  }

  // Drawing
  private updatePacketVisual(packet: Packet, view: Graphics) {
    view.clear();
    let color: number = COLOR.PACKET;
    if (packet.isEncrypted) {
      color = COLOR.PACKET_ENCRYPTED; // Enc
    } else if (packet.isResponse) {
      color = COLOR.PACKET_RESPONCE; // greem
    } else if (packet.type === "malicious" && packet.isStealth) {
      color = COLOR.PACKET;
    } else if (packet.type === "malicious") {
      color = COLOR.PACKET_MALICIOUS; // red
    }

    view.circle(0, 0, 5).fill({ color });
    view.circle(0, 0, 8).stroke({ color, alpha: 0.3, width: 2 });
  }

  tick(deltaMS: number) {
    for (const [id, packet] of this.packets.entries()) {
      const view = this.views.get(id)!;

      const fromNode = this.nodeLayer.get(packet.path[packet.currentSegment]);
      const toNode = this.nodeLayer.get(packet.path[packet.currentSegment + 1]);
      if (!fromNode || !toNode) {
        view.destroy();
        this.views.delete(id);
        this.packets.delete(id);
        continue;
      }

      const dx = toNode.data.x - fromNode.data.x;
      const dy = toNode.data.y - fromNode.data.y;
      const distance = Math.hypot(dx, dy);
      const hopTime = Math.max(
        PACKET.MIN_HOP_TIME,
        Math.min(distance / this.speed, PACKET.MAX_HOP_TIME),
      );

      packet.progress += deltaMS / hopTime;

      if (packet.progress >= 1) {
        // Incrementing BEFORE check
        if (toNode.data.status === "active") {
          toNode.data.currentLoad += toNode.data.getPacketLoadCost(packet);
        }

        if (!toNode.data.canPassPacket(packet)) {
          if (this.onPacketBlocked) this.onPacketBlocked(packet);
          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }

        // SKZI logic
        if (
          toNode.data instanceof CryptoNode &&
          packet.type === "data" &&
          !packet.isResponse &&
          !packet.isEncrypted
        ) {
          packet.isEncrypted = true;
          this.updatePacketVisual(packet, view); // MONEY! QUE PROFITA!
        }

        // IDS logic (in IDS mode, remove stealth and report the threat)
        if (
          toNode.data instanceof IDSNode &&
          !toNode.data.ipsMode &&
          packet.type === "malicious" &&
          packet.isStealth
        ) {
          packet.isStealth = false;
          toNode.data.detectedCount++;
          this.updatePacketVisual(packet, view);
          if (this.onThreatDetected) {
            this.onThreatDetected(packet, toNode.data); // Stop right there, stealthy one!
          }
        }
        // Request
        if (toNode.data.type === "server" && !packet.isResponse) {
          if (this.onServerReceiveRequest) this.onServerReceiveRequest(packet);

          // Its a virus
          if (packet.type === "malicious" && this.onPacketArrive) {
            this.onPacketArrive(packet);
          }

          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }

        // next step
        packet.currentSegment++;
        packet.progress = 0;

        if (packet.currentSegment >= packet.path.length - 1) {
          if (this.onPacketArrive) this.onPacketArrive(packet);
          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }
      }

      this.updateViewPosition(packet, view);
    }
  }

  private updateViewPosition(packet: Packet, view: Graphics) {
    const fromNode = this.nodeLayer.get(packet.path[packet.currentSegment]);
    const toNode = this.nodeLayer.get(packet.path[packet.currentSegment + 1]);

    // Deleting node
    if (!fromNode || !toNode) return;

    const from = fromNode.data;
    const to = toNode.data;

    view.x = from.x + (to.x - from.x) * packet.progress;
    view.y = from.y + (to.y - from.y) * packet.progress;
  }
}
