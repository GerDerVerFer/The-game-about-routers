import { ECONOMY } from "../Config";
import type { CanvasRenderer } from "../Modules/Canvas";
import {
  FirewallNode,
  IDSNode,
  RouterNode,
  ServerNode,
  type BaseNode,
  type FirewallAction,
  type FirewallCondition,
  type RouterMode,
  type ServerRole,
  SwitchNode,
} from "../Nodes/Types";
import type { AlertsManager } from "./Alerts";

export class InspectorPanel {
  private readonly panelEl = document.getElementById("inspector")!;
  private readonly contentEl = document.getElementById("inspector-content")!;

  private currentId: string | null = null;
  private lastStateKey: string | null = null;
  public getSelectedId(): string | null {
    return this.currentId;
  }

constructor(
    private scene: CanvasRenderer,
    private alerts: AlertsManager,
    private onDeleteSelected?: (nodeId: string) => void,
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
        "Выберите устройство на схеме для просмотра деталей.<br><br><i>(Удерживайте ПКМ по ноде/связи или нажмите Delete — удалить)</i>";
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
        ? `fw_${nodeView.data.overloadPolicy}_${nodeView.data.rules.map((r) => `${r.id}:${r.condition}:${r.action}`).join(",")}`
        : nodeView.data instanceof IDSNode
          ? `ids_${nodeView.data.ipsMode}_${nodeView.data.pendingIpsMode}_${nodeView.data.detectedCount}_${nodeView.data.blockedCount}`
          : nodeView.data instanceof RouterNode
            ? `rt_${nodeView.data.routingMode}`
            : nodeView.data instanceof ServerNode
              ? `srv_${nodeView.data.role}`
              : "";
    const portsUsed = this.scene.links.getNeighborCount(nodeView.data.id);
    const stateKey = `${nodeView.data.status}_${portsUsed}_${loadRounded}_${rebootRounded}_${installProgress}_${extraState}`;
    if (
      !force &&
      document.activeElement instanceof HTMLSelectElement &&
      this.contentEl.contains(document.activeElement)
    ) {
      return;
    }
    if (!force && this.lastStateKey === stateKey) return;
    this.lastStateKey = stateKey;

    this.contentEl.className = "";
    let statusHtml = "";

    if (nodeView.data.status === "installing") {
      const percent = Math.round(nodeView.data.installationProgress * 100);
      statusHtml = `<p style="color: #ffd700;">Статус: Установка (${percent}%)</p>`;
    } else if (nodeView.data.status === "awaiting_config") {
      statusHtml = `
        <p style="color: #f59e0b; margin-bottom: 8px;">Статус: Ожидает настройки</p>
        ${this.renderDeviceSettings(nodeView.data)}
        <button id="btn-activate" style="background: #f59e0b; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 12px;">Активировать</button>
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

      statusHtml += this.renderDeviceSettings(nodeView.data);

      if (nodeView.data.type !== "external") {
        statusHtml += `<button id="btn-reboot" style="background: #4c1d95; color: #e9d5ff; border: 1px solid #7c3aed; padding: 9px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 10px;">Перезагрузить [R]</button>`;
      }
      statusHtml += `<button id="btn-toggle" style="background: #636973; color: #fff; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 8px;">Выключить [E]</button>`;
    } else if (nodeView.data.status === "rebooting") {
      const rebootPercent = Math.round(
        (1 - nodeView.data.rebootTimer / nodeView.data.rebootDuration) * 100,
      );
      statusHtml = `<p style="color: #ef4444; font-weight: bold; margin-bottom: 12px;">Перезагрузка (${rebootPercent}%)</p>`;
    } else if (nodeView.data.status === "disabled") {
      statusHtml = `<p style="color: #636973; margin-bottom: 12px;">Статус: Выключено</p>`;
      statusHtml += this.renderDeviceSettings(nodeView.data);
      statusHtml += `<button id="btn-toggle" style="background: #4ade80; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 12px;">Включить [E]</button>`;
    }

    const portsColor =
      portsUsed >= nodeView.data.maxPorts ? "#f59e0b" : "#94a3b8";

    const deleteBtnHtml =
      nodeView.data.type !== "external"
        ? `<button id="btn-delete-node" style="background: #7f1d1d; color: #fecaca; border: 1px solid #991b1b; padding: 8px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 10px;">Удалить устройство [Del]</button>`
        : "";

    this.contentEl.innerHTML = `
      <p><strong>ID:</strong> ${nodeView.data.id}</p>
      <p><strong>Тип:</strong> ${nodeView.data.type.toUpperCase()}</p>
      <p><strong>Порты:</strong> <span style="color: ${portsColor};">${portsUsed} / ${nodeView.data.maxPorts}</span></p>
      <p><strong>Координаты:</strong> X: ${Math.round(nodeView.data.x)}, Y: ${Math.round(nodeView.data.y)}</p>
      <hr style="border-color: #2a2f3a; margin: 12px 0;" />
      ${statusHtml}
      ${deleteBtnHtml}
    `;
    

    this.bindButtons(nodeId);
  }

  private renderDeviceSettings(node: BaseNode): string {
    let html = "";

    if (node instanceof RouterNode) {
      const mode = node.routingMode;
      const hints: Record<RouterMode, string> = {
        balanced: "Обходит загруженные узлы для защиты от перегрева.",
        shortest: "Идёт по минимуму переходов без учёта нагрузки.",
        secure: "Направляет поток через СКЗИ, IDS и Фаервол при наличии пути.",
      };
      const btnStyle = (active: boolean) =>
        `flex: 1; padding: 7px 4px; border-radius: 4px; font-size: 11px; cursor: pointer; border: 1px solid ${active ? "#38bdf8" : "#3f4552"}; background: ${active ? "#1e3a5f" : "#2a2f3a"}; color: ${active ? "#ffffff" : "#94a3b8"}; font-weight: ${active ? "bold" : "normal"};`;

      html += `
        <p style="margin-top: 10px; margin-bottom: 6px; font-size: 12px; color: #94a3b8;">Маршрутизация:</p>
        <div style="display: flex; gap: 4px;">
          <button data-router-mode="balanced" style="${btnStyle(mode === "balanced")}">Баланс</button>
          <button data-router-mode="shortest" style="${btnStyle(mode === "shortest")}">Краткий</button>
          <button data-router-mode="secure" style="${btnStyle(mode === "secure")}">Защита</button>
        </div>
        <p style="color: #64748b; font-size: 11px; margin-top: 6px;">${hints[mode]}</p>
      `;
    }

    if (node instanceof ServerNode) {
      const role = node.role;
      const hints: Record<ServerRole, string> = {
        universal: "Принимает трафик от офиса и из Интернета (ёмкость 14).",
        internal:
          "Только внутренние клиенты. Изолирован от атак извне (ёмкость 18).",
        public: "Только заказы из Интернета. Не мешает офису (ёмкость 18).",
      };
      const btnStyle = (active: boolean) =>
        `flex: 1; padding: 7px 4px; border-radius: 4px; font-size: 11px; cursor: pointer; border: 1px solid ${active ? "#4ade80" : "#3f4552"}; background: ${active ? "#1a3b2c" : "#2a2f3a"}; color: ${active ? "#ffffff" : "#94a3b8"}; font-weight: ${active ? "bold" : "normal"};`;

      html += `
        <p style="margin-top: 10px; margin-bottom: 6px; font-size: 12px; color: #94a3b8;">Назначение сервера:</p>
        <div style="display: flex; gap: 4px;">
          <button data-server-role="universal" style="${btnStyle(role === "universal")}">Общий</button>
          <button data-server-role="internal" style="${btnStyle(role === "internal")}">Внутр.</button>
          <button data-server-role="public" style="${btnStyle(role === "public")}">Публ.</button>
        </div>
        <p style="color: #64748b; font-size: 11px; margin-top: 6px;">${hints[role]}</p>
      `;
    }
    if (node instanceof SwitchNode) {
      html += `<p style="color: #94a3b8; font-size: 12px; margin-top: 8px;">L2-концентратор (8 портов). Локальный трафик внутри отдела не грузит Роутер.</p>`;
    }

    if (node instanceof FirewallNode) {
      const condOptions: { value: FirewallCondition; label: string }[] = [
        { value: "malicious", label: "Явная угроза" },
        { value: "external", label: "Внешний" },
        { value: "encrypted", label: "Зашифр." },
        { value: "unencrypted", label: "Без шифра" },
        { value: "any", label: "Любой" },
      ];
      const actionOptions: { value: FirewallAction; label: string }[] = [
        { value: "block", label: "Блок" },
        { value: "allow", label: "Пропуск" },
      ];

      const rulesHtml = node.rules
        .map((rule, idx) => {
          const condSelect = condOptions
            .map(
              (o) =>
                `<option value="${o.value}" ${o.value === rule.condition ? "selected" : ""}>${o.label}</option>`,
            )
            .join("");
          const actSelect = actionOptions
            .map(
              (o) =>
                `<option value="${o.value}" ${o.value === rule.action ? "selected" : ""}>${o.label}</option>`,
            )
            .join("");

          const borderAccent = rule.action === "block" ? "#ef4444" : "#22c55e";

          return `
            <div style="background: #171b24; border: 1px solid #2a2f3a; border-left: 3px solid ${borderAccent}; border-radius: 4px; padding: 6px; margin-bottom: 6px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 11px; color: #64748b;">
                <span>#${idx + 1}</span>
                <div style="display: flex; gap: 4px;">
                  <button data-fw-up="${idx}" ${idx === 0 ? "disabled" : ""} style="background: #2a2f3a; border: none; border-radius: 3px; padding: 1px 6px; font-size: 10px; cursor: pointer; opacity: ${idx === 0 ? 0.35 : 1};">▲</button>
                  <button data-fw-down="${idx}" ${idx === node.rules.length - 1 ? "disabled" : ""} style="background: #2a2f3a; border: none; border-radius: 3px; padding: 1px 6px; font-size: 10px; cursor: pointer; opacity: ${idx === node.rules.length - 1 ? 0.35 : 1};">▼</button>
                  <button data-fw-del="${idx}" style="background: #3f2229; color: #f87171; border: none; border-radius: 3px; padding: 1px 6px; font-size: 10px; cursor: pointer;">×</button>
                </div>
              </div>
              <div style="display: flex; gap: 4px;">
                <select data-fw-cond="${idx}" style="flex: 1.4; background: #2a2f3a; color: #cfd5de; border: 1px solid #3f4552; border-radius: 4px; padding: 4px; font-size: 11px; font-family: inherit;">
                  ${condSelect}
                </select>
                <select data-fw-act="${idx}" style="flex: 1; background: #2a2f3a; color: ${rule.action === "block" ? "#f87171" : "#4ade80"}; border: 1px solid #3f4552; border-radius: 4px; padding: 4px; font-size: 11px; font-family: inherit; font-weight: bold;">
                  ${actSelect}
                </select>
              </div>
            </div>
          `;
        })
        .join("");

      const conflicts = node.getRuleConflicts();
      const conflictsHtml = conflicts
        .map(
          (w) =>
            `<p style="color: #f59e0b; font-size: 11px; margin-top: 4px;">⚠ ${w}</p>`,
        )
        .join("");

      const addDisabled = node.rules.length >= node.maxRules;
      const isFailOpen = node.overloadPolicy === "fail_open";

      html += `
        <div style="margin-top: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12px; color: #94a3b8;">Правила (${node.rules.length}/${node.maxRules}):</span>
            <span style="font-size: 11px; color: #64748b;">Баз. нагр: +${node.getMinLoad()}</span>
          </div>
          ${rulesHtml || '<p style="color: #64748b; font-size: 11px; margin-bottom: 6px;">Правил нет — пропускается весь трафик.</p>'}
          <button id="btn-fw-add" ${addDisabled ? "disabled" : ""} style="background: #2a2f3a; border: 1px dashed #3f4552; color: #cfd5de; padding: 6px; width: 100%; border-radius: 4px; font-size: 11px; cursor: pointer; opacity: ${addDisabled ? 0.45 : 1};">+ Добавить правило</button>
          ${conflictsHtml}
          <p style="margin-top: 10px; margin-bottom: 4px; font-size: 12px; color: #94a3b8;">При 100% нагрузке:</p>
          <button id="btn-fw-overload" style="background: ${isFailOpen ? "#78350f" : "#1e293b"}; border: 1px solid ${isFailOpen ? "#f59e0b" : "#3f4552"}; color: ${isFailOpen ? "#fbbf24" : "#cbd5e1"}; padding: 7px; width: 100%; border-radius: 4px; font-size: 11px; font-weight: bold; cursor: pointer;">
            ${isFailOpen ? "Fail-Open (пропуск без проверки)" : "Fail-Closed (сброс лишнего)"}
          </button>
        </div>
      `;
    }

    if (node.type === "crypto") {
      html += `<p style="color: #fbbf24; margin-top: 8px;">Шифрование трафика: ВКЛ</p>`;
      html += `<p style="color: #94a3b8; font-size: 12px;">Приносит x${ECONOMY.ENCRYPTED_INCOME_MULT} дохода</p>`;
    }

    if (node instanceof IDSNode) {
      const modeColor = node.ipsMode ? "#38bdf8" : "#f59e0b";
      const currentModeLabel = node.ipsMode
        ? "IPS (Активная блокировка)"
        : "IDS (Только детекция)";

      let pendingHtml = "";
      let btnText = "";

      if (node.status === "awaiting_config" || node.status === "disabled") {
        btnText = node.ipsMode ? "Выбрать IDS" : "Выбрать IPS";
      } else if (node.pendingIpsMode !== null) {
        const targetName = node.pendingIpsMode ? "IPS" : "IDS";
        pendingHtml = `<p style="color: #c084fc; font-size: 12px; margin-top: 4px; font-weight: bold;">Ожидает перезагрузки → ${targetName}</p>`;
        btnText = `Отменить смену на ${targetName}`;
      } else {
        btnText = node.ipsMode
          ? "Подготовить переход в IDS"
          : "Подготовить переход в IPS";
      }

      html += `
        <p style="margin-top: 8px;">Режим: <strong style="color: ${modeColor};">${currentModeLabel}</strong></p>
        ${pendingHtml}
        <p style="color: #94a3b8; font-size: 12px; margin-top: 4px;">
          Обнаружено: ${node.detectedCount} | Заблокировано: ${node.blockedCount}
        </p>
        <button id="btn-ids-mode" style="background: ${modeColor}; color: #171b24; border: none; padding: 10px; width: 100%; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 8px;">${btnText}</button>
      `;
    }

    return html;
  }

  private bindButtons(nodeId: string): void {
    const nodeView = this.scene.nodes.get(nodeId);
    if (!nodeView) return;
    if (nodeView.data.type !== "external") {
      document
        .getElementById("btn-delete-node")
        ?.addEventListener("click", () => {
          this.onDeleteSelected?.(nodeId);
        });
    }
    const canConfigure =
      nodeView.data.status === "awaiting_config" ||
      nodeView.data.status === "active" ||
      nodeView.data.status === "disabled";

    if (nodeView.data.status === "awaiting_config") {
      document.getElementById("btn-activate")?.addEventListener("click", () => {
        nodeView.data.status = "active";
        nodeView.data.isUsed = true;
        nodeView.data.currentLoad = nodeView.data.getMinLoad();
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

    if (canConfigure && nodeView.data instanceof RouterNode) {
      const routerNode = nodeView.data;
      document
        .querySelectorAll<HTMLButtonElement>("[data-router-mode]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            routerNode.routingMode = btn.dataset.routerMode as RouterMode;
            nodeView.updateVisuals();
            this.update(nodeId, true);
          });
        });
    }

    if (canConfigure && nodeView.data instanceof ServerNode) {
      const serverNode = nodeView.data;
      document
        .querySelectorAll<HTMLButtonElement>("[data-server-role]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            serverNode.setRole(btn.dataset.serverRole as ServerRole);
            nodeView.updateVisuals();
            this.update(nodeId, true);
          });
        });
    }
    if (canConfigure && nodeView.data instanceof FirewallNode) {
      const fwNode = nodeView.data;
      const syncMinLoad = () => {
        if (fwNode.status === "active") {
          fwNode.currentLoad = Math.max(
            fwNode.currentLoad,
            fwNode.getMinLoad(),
          );
        }
      };

      document.getElementById("btn-fw-add")?.addEventListener("click", () => {
        fwNode.addRule();
        syncMinLoad();
        this.update(nodeId, true);
      });

      document
        .getElementById("btn-fw-overload")
        ?.addEventListener("click", () => {
          fwNode.overloadPolicy =
            fwNode.overloadPolicy === "fail_closed"
              ? "fail_open"
              : "fail_closed";
          this.update(nodeId, true);
        });

      document
        .querySelectorAll<HTMLSelectElement>("[data-fw-cond]")
        .forEach((sel) => {
          sel.addEventListener("change", () => {
            const idx = Number(sel.dataset.fwCond);
            if (fwNode.rules[idx]) {
              fwNode.rules[idx].condition = sel.value as FirewallCondition;
              this.update(nodeId, true);
            }
          });
        });

      document
        .querySelectorAll<HTMLSelectElement>("[data-fw-act]")
        .forEach((sel) => {
          sel.addEventListener("change", () => {
            const idx = Number(sel.dataset.fwAct);
            if (fwNode.rules[idx]) {
              fwNode.rules[idx].action = sel.value as FirewallAction;
              this.update(nodeId, true);
            }
          });
        });

      document
        .querySelectorAll<HTMLButtonElement>("[data-fw-up]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            fwNode.moveRule(Number(btn.dataset.fwUp), -1);
            this.update(nodeId, true);
          });
        });

      document
        .querySelectorAll<HTMLButtonElement>("[data-fw-down]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            fwNode.moveRule(Number(btn.dataset.fwDown), 1);
            this.update(nodeId, true);
          });
        });

      document
        .querySelectorAll<HTMLButtonElement>("[data-fw-del]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            fwNode.removeRule(Number(btn.dataset.fwDel));
            syncMinLoad();
            this.update(nodeId, true);
          });
        });
    }

    if (canConfigure && nodeView.data instanceof IDSNode) {
      const idsNode = nodeView.data;
      document.getElementById("btn-ids-mode")?.addEventListener("click", () => {
        const queued = idsNode.toggleMode();
        nodeView.updateVisuals();
        if (queued) {
          const msg =
            idsNode.pendingIpsMode !== null
              ? `Запланирован переход в ${idsNode.pendingIpsMode ? "IPS" : "IDS"} (нужен ребут)`
              : "Смена режима отменена";
          this.alerts.showWorldAlert(msg, idsNode.x, idsNode.y, "info");
        }
        this.update(nodeId, true);
      });
    }

    if (
      nodeView.data.status === "active" &&
      nodeView.data.type !== "external"
    ) {
      document.getElementById("btn-reboot")?.addEventListener("click", () => {
        this.triggerManualReboot();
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
          nodeView.data.currentLoad = nodeView.data.getMinLoad();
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
  public triggerActivateOrToggle(): void {
    if (!this.currentId) return;
    const btn =
      document.getElementById("btn-activate") ??
      document.getElementById("btn-toggle");
    btn?.click();
  }

  public triggerManualReboot(): void {
    if (!this.currentId) return;
    const nodeView = this.scene.nodes.get(this.currentId);
    if (
      !nodeView ||
      nodeView.data.status !== "active" ||
      nodeView.data.type === "external"
    ) {
      return;
    }

    if (nodeView.data instanceof IDSNode) {
      nodeView.data.manualReboot();
    } else {
      nodeView.data.triggerReboot();
    }
    nodeView.updateVisuals();
    this.alerts.showWorldAlert(
      "Ручная перезагрузка...",
      nodeView.data.x,
      nodeView.data.y,
      "reboot",
    );
    this.update(this.currentId, true);
  }
}
