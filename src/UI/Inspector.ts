import { ECONOMY } from "../Config";
import type { CanvasRenderer } from "../Modules/Canvas";
import { FirewallNode, IDSNode } from "../Nodes/Types";
import type { AlertsManager } from "./Alerts";

export class InspectorPanel {
  private readonly panelEl = document.getElementById("inspector")!;
  private readonly contentEl = document.getElementById("inspector-content")!;

  private currentId: string | null = null;
  private lastStateKey: string | null = null;

  constructor(
    private scene: CanvasRenderer,
    private alerts: AlertsManager,
  ) {}

  public refresh(): void {
    if (this.currentId) {
      this.update(this.currentId);
    }
  }

  public update(nodeId: string | null, force = false): void {
    this.panelEl.classList.toggle("is-empty", !nodeId);

    if (nodeId !== this.currentId) force = true;
    this.currentId = nodeId;

    if (!nodeId) {
      this.contentEl.className = "empty-msg";
      this.contentEl.innerHTML =
        "Выберите устройство на схеме для просмотра деталей.<br><br><i>(ПКМ по ноде/связи — удалить)</i>";
      this.lastStateKey = null;
      return;
    }

    const nodeView = this.scene.nodes.get(nodeId);
    if (!nodeView) return;

    const loadRounded =
      "currentLoad" in nodeView.data
        ? Math.floor(nodeView.data.currentLoad)
        : "";
    const rebootRounded =
      "rebootTimer" in nodeView.data
        ? Math.floor(nodeView.data.rebootTimer / 100)
        : "";
    const installProgress =
      nodeView.data.status === "installing"
        ? Math.floor(nodeView.data.installationProgress * 10)
        : "";
    const extraState =
      nodeView.data instanceof FirewallNode
        ? `fw_${nodeView.data.blockMalicious}`
        : nodeView.data instanceof IDSNode
          ? `ids_${nodeView.data.ipsMode}_${nodeView.data.detectedCount}_${nodeView.data.blockedCount}`
          : "";

    const stateKey = `${nodeView.data.status}_${loadRounded}_${rebootRounded}_${installProgress}_${extraState}`;
    if (!force && this.lastStateKey === stateKey) return;
    this.lastStateKey = stateKey;

    this.contentEl.className = "";
    let statusHtml = "";

    if (nodeView.data.status === "installing") {
      const percent = Math.round(nodeView.data.installationProgress * 100);
      statusHtml = `<p style="color: #ffd700;">Статус: Установка (${percent}%)</p>`;
    } else if (nodeView.data.status === "awaiting_config") {
      statusHtml = `
        <p style="color: #f59e0b; margin-bottom: 12px;">Статус: Ожидает настройки</p>
        <button id="btn-activate" style="background: #f59e0b; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer;">Активировать</button>
      `;
    } else if (nodeView.data.status === "active") {
      statusHtml = `<p style="color: #4ade80; margin-bottom: 12px;">Статус: Работает</p>`;

      if (
        "maxCapacity" in nodeView.data &&
        "currentLoad" in nodeView.data &&
        nodeView.data.maxCapacity > 0
      ) {
        const loadPercent = Math.round(
          (nodeView.data.currentLoad / nodeView.data.maxCapacity) * 100,
        );
        let loadColor = "#4ade80";
        if (loadPercent > 80) loadColor = "#ef4444";
        else if (loadPercent > 50) loadColor = "#f59e0b";

        statusHtml += `<p style="margin-top: 8px;">Нагрузка: <span style="color: ${loadColor};">${Math.floor(nodeView.data.currentLoad)} / ${nodeView.data.maxCapacity}</span></p>`;
      }

      if (nodeView.data instanceof FirewallNode) {
        const ruleColor = nodeView.data.blockMalicious ? "#ef4444" : "#636973";
        const ruleText = nodeView.data.blockMalicious
          ? "Блокировка вирусов: ВКЛ"
          : "Блокировка вирусов: ВЫКЛ";
        statusHtml += `<button id="btn-firewall-rule" style="background: ${ruleColor}; color: #fff; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 8px;">${ruleText}</button>`;
      }

      if (nodeView.data.type === "crypto") {
        statusHtml += `<p style="color: #fbbf24; margin-top: 8px;">Шифрование трафика: ВКЛ</p>`;
        statusHtml += `<p style="color: #94a3b8; font-size: 12px;">Приносит x${ECONOMY.ENCRYPTED_INCOME_MULT} дохода</p>`;
      }

      if (nodeView.data instanceof IDSNode) {
        const modeColor = nodeView.data.ipsMode ? "#38bdf8" : "#f59e0b";
        const currentModeLabel = nodeView.data.ipsMode
          ? "IPS (Активная блокировка)"
          : "IDS (Только детекция)";
        const btnText = nodeView.data.ipsMode
          ? "Переключить в IDS (перезагрузка)"
          : "Переключить в IPS (перезагрузка)";

        statusHtml += `
          <p style="margin-top: 8px;">Режим: <strong style="color: ${modeColor};">${currentModeLabel}</strong></p>
          <p style="color: #94a3b8; font-size: 12px; margin-top: 4px;">
            Обнаружено: ${nodeView.data.detectedCount} | Заблокировано: ${nodeView.data.blockedCount}
          </p>
          <button id="btn-ids-mode" style="background: ${modeColor}; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 8px;">${btnText}</button>
        `;
      }

      statusHtml += `<button id="btn-toggle" style="background: #636973; color: #fff; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 8px;">Выключить устройство</button>`;
    } else if (nodeView.data.status === "rebooting") {
      const rebootPercent = Math.round(
        (1 - nodeView.data.rebootTimer / nodeView.data.rebootDuration) * 100,
      );
      statusHtml = `<p style="color: #ef4444; font-weight: bold; margin-bottom: 12px;">Перезагрузка (${rebootPercent}%)</p>`;
    } else if (nodeView.data.status === "disabled") {
      statusHtml = `<p style="color: #636973; margin-bottom: 12px;">Статус: Выключено</p>`;
      statusHtml += `<button id="btn-toggle" style="background: #4ade80; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer;">Включить</button>`;
    }

    this.contentEl.innerHTML = `
      <p><strong>ID:</strong> ${nodeView.data.id}</p>
      <p><strong>Тип:</strong> ${nodeView.data.type.toUpperCase()}</p>
      <p><strong>Координаты:</strong> X: ${Math.round(nodeView.data.x)}, Y: ${Math.round(nodeView.data.y)}</p>
      <hr style="border-color: #2a2f3a; margin: 12px 0;" />
      ${statusHtml}
    `;

    this.bindButtons(nodeId);
  }

  private bindButtons(nodeId: string): void {
    const nodeView = this.scene.nodes.get(nodeId);
    if (!nodeView) return;

    if (nodeView.data.status === "awaiting_config") {
      document.getElementById("btn-activate")?.addEventListener("click", () => {
        nodeView.data.status = "active";
        nodeView.data.isUsed = true;
        nodeView.updateVisuals();
        this.alerts.showWorldAlert(
          "Устройство активировано!",
          nodeView.data.x,
          nodeView.data.y,
          "success",
        );
        this.update(nodeId, true);
      });
    }

    if (
      nodeView.data instanceof FirewallNode &&
      nodeView.data.status === "active"
    ) {
      const fwNode = nodeView.data;
      document
        .getElementById("btn-firewall-rule")
        ?.addEventListener("click", () => {
          fwNode.blockMalicious = !fwNode.blockMalicious;
          this.update(nodeId, true);
        });
    }

    if (nodeView.data instanceof IDSNode && nodeView.data.status === "active") {
      const idsNode = nodeView.data;
      document.getElementById("btn-ids-mode")?.addEventListener("click", () => {
        idsNode.toggleMode();
        nodeView.updateVisuals();
        this.alerts.showWorldAlert(
          `Перезагрузка: переход в ${idsNode.getDisplayLabel()}`,
          idsNode.x,
          idsNode.y,
          "reboot",
        );
        this.update(nodeId, true);
      });
    }

    if (
      nodeView.data.status === "active" ||
      nodeView.data.status === "disabled"
    ) {
      document.getElementById("btn-toggle")?.addEventListener("click", () => {
        if (nodeView.data.status === "active") {
          nodeView.data.status = "disabled";
          this.alerts.showWorldAlert(
            "Устройство выключено",
            nodeView.data.x,
            nodeView.data.y,
            "info",
          );
        } else {
          nodeView.data.status = "active";
          nodeView.data.isUsed = true;
          this.alerts.showWorldAlert(
            "Устройство включено",
            nodeView.data.x,
            nodeView.data.y,
            "success",
          );
        }
        nodeView.updateVisuals();
        this.update(nodeId, true);
      });
    }
  }
}
