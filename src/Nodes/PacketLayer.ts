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

// Manages packet movement, rendering, and node interaction along network paths.
export class PacketLayer {
  readonly display = new Container();
  private packets = new Map<string, Packet>();
  private views = new Map<string, Graphics>();
  private nodeLayer: NodeLayer;

  // Packet Speed in ppm
  private readonly speed = PACKET.SPEED; // Pixels per millisecond

  // Optional callbacks for packet arrival and network-security events.
  public onPacketArrive?: (packet: Packet) => void;
  public onPacketBlocked?: (packet: Packet) => void;
  public onServerReceiveRequest?: (packet: Packet) => void;
  public onThreatDetected?: (packet: Packet, idsNode: BaseNode) => void;

  constructor(nodeLayer: NodeLayer) {
    this.nodeLayer = nodeLayer;
  }

  // Creates a packet, adds it to the active packet maps, and renders it.
  spawn(
    path: string[],
    type: "data" | "malicious",
    sourceId: string,
    targetId: string,
    isResponse: boolean = false,
    isEncrypted: boolean = false,
    isStealth: boolean = false,
  ) {
    // A packet needs at least one segment, containing a source and a target.
    if (path.length < 2) return;

    const fromNode = this.nodeLayer.get(path[0]);
    const toNode = this.nodeLayer.get(path[1]);
    if (!fromNode || !toNode) return;

    const packet = createPacket(path, type, sourceId, targetId, isResponse);
    packet.isEncrypted = isEncrypted;
    packet.isStealth = isStealth;
    packet.isExternal = fromNode.data.type === "external";
    this.packets.set(packet.id, packet);

    const view = new Graphics();
    this.updatePacketVisual(packet, view);

    this.views.set(packet.id, view);
    this.display.addChild(view);
    this.updateViewPosition(packet, view);
  }

  // Updates the packet's color and graphics to reflect its current state.
  private updatePacketVisual(packet: Packet, view: Graphics) {
    view.clear();
    let color: number = COLOR.PACKET;

    if (packet.isEncrypted) {
      // Encrypted packets use the encryption color.
      color = COLOR.PACKET_ENCRYPTED;
    } else if (packet.isResponse) {
      // Response packets use the response color.
      color = COLOR.PACKET_RESPONCE;
    } else if (packet.type === "malicious" && packet.isStealth) {
      // Keep stealth packets visually inconspicuous until detected.
      color = COLOR.PACKET;
    } else if (packet.type === "malicious") {
      // Detected malicious packets use the malicious color.
      color = COLOR.PACKET_MALICIOUS;
    }

    view.circle(0, 0, 5).fill({ color });
    view.circle(0, 0, 8).stroke({ color, alpha: 0.3, width: 2 });
  }

  // Advances every active packet and handles the events at each destination node.
  tick(deltaMS: number) {
    for (const [id, packet] of this.packets.entries()) {
      const view = this.views.get(id)!;

      const fromNode = this.nodeLayer.get(packet.path[packet.currentSegment]);
      const toNode = this.nodeLayer.get(packet.path[packet.currentSegment + 1]);

      // Remove packets when a required path node no longer exists.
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

      // Run destination-node processing once the packet reaches the target.
      if (packet.progress >= 1) {
        // Add the packet's load cost before checking whether it can pass.
        if (toNode.data.status === "active") {
          toNode.data.currentLoad += toNode.data.getPacketLoadCost(packet);
        }

        // Stop and remove the packet if the destination node rejects it.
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

        // Incoming server requests are handled separately from returned responses.
        if (toNode.data.type === "server" && !packet.isResponse) {
          if (this.onServerReceiveRequest) this.onServerReceiveRequest(packet);

          // Notify listeners when a malicious packet reaches the server.
          if (packet.type === "malicious" && this.onPacketArrive) {
            this.onPacketArrive(packet);
          }

          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }

        const isFinalHop = packet.currentSegment + 1 >= packet.path.length - 1;
        if (isFinalHop) {
          if (
            packet.type === "data" &&
            !packet.isResponse &&
            (toNode.data.type === "server" || toNode.data.type === "external")
          ) {
            if (this.onServerReceiveRequest) {
              this.onServerReceiveRequest(packet);
            }
          } else {
            if (this.onPacketArrive) {
              this.onPacketArrive(packet);
            }
          }

          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }

        // next step
        packet.currentSegment++;
        packet.progress = 0;

        // Safety check for paths that end before the next segment is reached.
        if (packet.currentSegment >= packet.path.length - 1) {
          if (this.onPacketArrive) this.onPacketArrive(packet);
          view.destroy();
          this.views.delete(id);
          this.packets.delete(id);
          continue;
        }
      }

      // Render the packet at its interpolated position on the current segment.
      this.updateViewPosition(packet, view);
    }
  }

  private updateViewPosition(packet: Packet, view: Graphics) {
    const fromNode = this.nodeLayer.get(packet.path[packet.currentSegment]);
    const toNode = this.nodeLayer.get(packet.path[packet.currentSegment + 1]);

    // Return if either endpoint was removed or is no longer part of the path.
    if (!fromNode || !toNode) return;

    const from = fromNode.data;
    const to = toNode.data;

    view.x = from.x + (to.x - from.x) * packet.progress;
    view.y = from.y + (to.y - from.y) * packet.progress;
  }
}
