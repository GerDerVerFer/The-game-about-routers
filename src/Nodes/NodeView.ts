import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { type BaseNode } from "./Types";
import { COLOR, NODE } from "../Config";

const Size = NODE.SIZE;

export class NodeView extends Container {
  public readonly data: BaseNode;
  private bg: Graphics;
  private progressBar: Graphics;
  private labelText: Text;
  private isSelected: boolean = false;

  constructor(data: BaseNode) {
    super();
    this.data = data;
    this.x = data.x;
    this.y = data.y;

    const isExternal = data.type === "external";
    const nodeScale = isExternal ? 1.5 : 1;
    const actualSize = Size * nodeScale;

    this.bg = new Graphics()
      .roundRect(-actualSize / 2, -actualSize / 2, actualSize, actualSize, 8)
      .fill({ color: COLOR.NODE_BG })
      .stroke({ color: COLOR.NODE_BORDER, width: NODE.BORDER_WIDTH });

    // Adding progressbar for installation progress
    this.progressBar = new Graphics();
    this.progressBar.y = Size / 2 + 4;

    this.labelText = new Text({
      text: data.getDisplayLabel(),
      style: new TextStyle({
        fontFamily: ["Cascadia Mono", "Cascadia Code", "monospace"],
        fontSize: 12,
        fill: COLOR.NODE_TEXT,
      }),
    });
    this.labelText.anchor.set(0.5);
    this.labelText.y = actualSize / 2 + 20;

    this.addChild(this.bg, this.labelText, this.progressBar);
    this.updateVisuals();
  }

  public setSelected(selected: boolean) {
    this.isSelected = selected;
    this.updateVisuals(); // Redrawing
  }

  public updateVisuals() {
    if (this.destroyed || this.bg.destroyed) return;
    this.bg.clear();

    const nextLabel = this.data.getDisplayLabel();
    if (this.labelText.text !== nextLabel) {
      this.labelText.text = nextLabel;
    }

    const isExternal = this.data.type === "external";
    const nodeScale = isExternal ? 1.5 : 1;
    const actualSize = Size * nodeScale;

    // Chnaging border color based on node status
    let borderColor: number = COLOR.NODE_BORDER;
    let borderWidth: number = NODE.BORDER_WIDTH;
    if (this.isSelected) {
      borderColor = COLOR.NODE_BORDER_SELECTED;
      borderWidth = NODE.BORDER_WIDTH_SELECTED;
    } else if (this.data.status === "installing") {
      borderColor = COLOR.NODE_INSTALLING;
    } else if (this.data.status === "awaiting_config") {
      borderColor = COLOR.NODE_AWAITING_CONFIG;
    } else if (this.data.status === "active") {
      // Blicking when on edge
      const isOverloaded = this.data.currentLoad >= this.data.maxCapacity;
      if (isOverloaded) {
        const blink = Math.floor(Date.now() / 150) % 2 === 0;
        borderColor = blink ? COLOR.NODE_BLINK_1 : COLOR.NODE_BLINK_2;
        borderWidth = 4;
      } else {
        borderColor = COLOR.NODE_ACTIVE;
      }
    } else if (this.data.status === "rebooting") {
      borderColor = COLOR.NODE_IN_REBOOT;
      borderWidth = NODE.BORDER_WIDTH_REBOOTING;
    } else if (this.data.status === "disabled") {
      borderColor = COLOR.NODE_DISABLED;
    }

    // Filling the background and border of the node
    this.bg
      .roundRect(
        -actualSize / 2,
        -actualSize / 2,
        actualSize,
        actualSize,
        NODE.BORDER_RADIUS,
      )
      .fill({ color: COLOR.NODE_BG })
      .stroke({ color: borderColor, width: borderWidth });

    // Updating the progress bar
    this.progressBar.clear();
    if (this.data.status === "installing") {
      const width = Size;
      const height = 4;
      const x = -Size / 2;
      this.progressBar.rect(x, 0, width, height).fill({ color: COLOR.NODE_BG });
      this.progressBar
        .rect(x, 0, width * this.data.installationProgress, height)
        .fill({ color: COLOR.NODE_INSTALLING });
    }
  }
}
