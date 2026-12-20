import { Application } from "pixi.js";
import { COLOR, WORLD, CAMERA, GRID, ECONOMY, NODE } from "./Config";
import { CanvasRenderer } from "./Modules/Canvas";
import { installCameraControls } from "./Modules/Controls";
import { DayCycleManager } from "./Modules/Daycycle";
import { GameSimulation } from "./Modules/Simulation";
import {
  ClientNode,
  ExternalNode,
  ServerNode,
  type BaseNode,
  type NodeTypes,
} from "./Nodes/Types";
import { AlertsManager } from "./UI/Alerts";
import { HUD, type ToolMode } from "./UI/HUD";
import { InspectorPanel } from "./UI/Inspector";
import { ContractManager } from "./Modules/Contracts";

export type { ToolMode };

async function init() {
  const app = new Application();
  await app.init({
    backgroundColor: COLOR.BG,
    resizeTo: window,
    antialias: true,
  });
  document.body.appendChild(app.canvas);

  const scene = new CanvasRenderer(
    app,
    {
      worldWidth: WORLD.WIDTH,
      worldHeight: WORLD.HEIGHT,
      minZoom: CAMERA.MIN_ZOOM,
      maxZoom: CAMERA.MAX_ZOOM,
    },
    {
      spacing: GRID.SPACING,
      radius: GRID.DOT_RADIUS,
      color: COLOR.GRID_DOT,
      alpha: GRID.DOT_ALPHA,
    },
  );
  const deleteNodeById = (nodeId: string) => {
    const nodeView = scene.nodes.get(nodeId);
    if (!nodeView) return;

    if (nodeView.data instanceof ExternalNode) {
      alerts.showWorldAlert(
        "Интернет нельзя удалить, это внешняя среда!",
        nodeView.data.x,
        nodeView.data.y,
        "error",
      );
      return;
    }

    const screenPos = scene.camera.worldToScreen(
      nodeView.data.x,
      nodeView.data.y,
      app.screen.width,
      app.screen.height,
    );
    sim.refundNode(nodeId, screenPos.x, screenPos.y);
    controls.clearSelection();
    inspector.update(null);
    scene.links.removeByNode(nodeId);
    scene.nodes.remove(nodeId);
  };

  const alerts = new AlertsManager(app, scene);
  const hud = new HUD(app);
  const inspector = new InspectorPanel(scene, alerts, deleteNodeById);
  const dayCycle = new DayCycleManager();
  const sim = new GameSimulation(app, scene, alerts, hud);
  const contracts = new ContractManager();
  
  const refreshContractHUD = () => {
    hud.updateContractWidget(contracts, contracts.evaluate(sim, scene));
  };
  hud.bindContractsUI(contracts, sim, scene, refreshContractHUD);

  // INTERNET
  const internetNode = scene.nodes.add(
    "external",
    WORLD.WIDTH / 2 - 300,
    WORLD.HEIGHT / 2 - 200,
  );
  internetNode.data.status = "active";
  internetNode.data.isUsed = true;
  internetNode.updateVisuals();

  // CONTROLS
  const controls = installCameraControls(
    app,
    scene,
    () => hud.getMode(),
    () => scene.redraw(),
    (fromId, toId) => {
      const fromNode = scene.nodes.get(fromId);
      const toNode = scene.nodes.get(toId);
      if (!fromNode || !toNode) return;

      const dist = Math.hypot(
        toNode.data.x - fromNode.data.x,
        toNode.data.y - fromNode.data.y,
      );
      if (dist > NODE.MAX_LINK_LENGTH) {
        alerts.showWorldAlert(
          `Слишком далеко (макс. ${NODE.MAX_LINK_LENGTH}px)!`,
          toNode.data.x,
          toNode.data.y,
          "error",
        );
        return;
      }

      const isEndpoint = (node: BaseNode) =>
        node instanceof ClientNode ||
        node instanceof ServerNode ||
        node instanceof ExternalNode;

      if (isEndpoint(fromNode.data) && isEndpoint(toNode.data)) {
        alerts.showWorldAlert(
          "Клиенты, серверы и Интернет соединяются только через сетевое оборудование!",
          toNode.data.x,
          toNode.data.y,
          "error",
        );
        const fromPortsUsed = scene.links.getNeighborCount(fromId);
        if (fromPortsUsed >= fromNode.data.maxPorts) {
          alerts.showWorldAlert(
            `На ${fromNode.data.getDisplayLabel()} нет портов (${fromPortsUsed}/${fromNode.data.maxPorts})!`,
            fromNode.data.x,
            fromNode.data.y,
            "error",
          );
          return;
        }

        const toPortsUsed = scene.links.getNeighborCount(toId);
        if (toPortsUsed >= toNode.data.maxPorts) {
          alerts.showWorldAlert(
            `На ${toNode.data.getDisplayLabel()} нет портов (${toPortsUsed}/${toNode.data.maxPorts})!`,
            toNode.data.x,
            toNode.data.y,
            "error",
          );
          return;
        }

        return;
      }

      scene.links.add(fromId, toId);
    },
    (nodeId) => inspector.update(nodeId),
    (nodeId, screenX, screenY) => sim.refundNode(nodeId, screenX, screenY),
    (msg, sx, sy, type) => alerts.showScreenAlert(msg, sx, sy, type),
  );

  hud.setOnExitConnectMode(() => controls.resetSelection());

  // HOTKEYS
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;

if (e.code === "Digit1" || e.key === "1") hud.setMode("pan");
      if (e.code === "Digit2" || e.key === "2") hud.setMode("connect");
      if (e.code === "Digit3" || e.key === "3") hud.setMode("delete");
      // ...
      if (e.code === "Delete" || e.code === "Backspace") {
        const selectedId = inspector.getSelectedId();
        if (selectedId) deleteNodeById(selectedId);
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        hud.setTimeScale(hud.getTimeScale() === 0 ? 1 : 0);
      }
      if (e.code === "KeyE") {
        inspector.triggerActivateOrToggle();
      }
      if (e.code === "KeyR") {
        inspector.triggerManualReboot();
      }
      if (e.code === "Escape" && hud.isContractsModalOpen()) {
        hud.closeContractsModal();
        return;
      }
      if (e.code === "Delete" || e.code === "Backspace") {
        const selectedId = inspector.getSelectedId();
        if (!selectedId) return;
        const nodeView = scene.nodes.get(selectedId);
        if (!nodeView) return;

        if (nodeView.data instanceof ExternalNode) {
          alerts.showWorldAlert(
            "Интернет нельзя удалить, это внешняя среда!",
            nodeView.data.x,
            nodeView.data.y,
            "error",
          );
          return;
        }

        const screenPos = scene.camera.worldToScreen(
          nodeView.data.x,
          nodeView.data.y,
          app.screen.width,
          app.screen.height,
        );
        sim.refundNode(selectedId, screenPos.x, screenPos.y);
        controls.clearSelection();
        inspector.update(null);
        scene.links.removeByNode(selectedId);
        scene.nodes.remove(selectedId);
      }
    },
    true,
  );

  // CATALOG
  document
    .querySelectorAll<HTMLButtonElement>("#catalog [data-add]")
    .forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const kind = btn.dataset.add as NodeTypes;
        const cost = ECONOMY.COST[kind] || 0;
        const mouse = e as MouseEvent;

        if (!sim.trySpend(cost, mouse.clientX, mouse.clientY)) return;

        const { width, height } = app.screen;
        const center = scene.camera.screenToWorld(
          width / 2,
          height / 2,
          width,
          height,
        );
        let snappedX = Math.round(center.x / GRID.SPACING) * GRID.SPACING;
        let snappedY = Math.round(center.y / GRID.SPACING) * GRID.SPACING;

        let isOccupied = true;
        while (isOccupied) {
          isOccupied = scene.nodes
            .getAll()
            .some((n) => n.data.x === snappedX && n.data.y === snappedY);
          if (isOccupied) {
            snappedX += GRID.SPACING;
            snappedY += GRID.SPACING;
          }
        }
        scene.nodes.add(kind, snappedX, snappedY);
      });
    });

  // GAME LOOP
  app.ticker.add((ticker) => {
    if (sim.isGameOver) return;

    hud.updateTime(dayCycle, ticker.deltaMS);

    const timeScale = hud.getTimeScale();
    if (timeScale === 0) return;

    const scaledDelta = ticker.deltaMS * timeScale;

    dayCycle.tick(scaledDelta, {
      onPhaseChange: () => hud.flashPhase(),
      onDayChange: () => sim.handleNewDay(),
      onPayday: (day) => sim.handlePayday(day),
      onFirmwareUpdate: () => sim.handleFirmwareUpdate(),
    });

    scene.nodes.tick(scaledDelta, (node) => {
      alerts.showWorldAlert(
        "Устройство ушло в перезагрузку!",
        node.x,
        node.y,
        "reboot",
      );
    });

    sim.spawnTraffic(scaledDelta, dayCycle, contracts.getModifiers());
    scene.packets.tick(scaledDelta);
    inspector.refresh();
    sim.tickFinance(scaledDelta);

    const contractRes = contracts.tick(scaledDelta, sim, scene);
    refreshContractHUD();

    if (contractRes.event === "completed" && contractRes.contract) {
      hud.showBannerNotice(
        `Контракт «${contractRes.contract.title}» выполнен! +$${contractRes.contract.rewardBudget}`,
        4500,
      );
      if (contractRes.isVictory) {
        const prevScale = hud.getTimeScale();
        hud.setTimeScale(0);
        hud.showVictory(dayCycle.day, sim.budget, sim.reputation, () => {
          hud.setTimeScale(prevScale || 1);
        });
      }
    } else if (contractRes.event === "failed" && contractRes.contract) {
      hud.showBannerNotice(
        `Контракт «${contractRes.contract.title}» сорван (${contractRes.failReason})! -$${contractRes.contract.failPenaltyBudget}`,
        4500,
      );
    }
  });

  inspector.update(null);
  hud.updateTime(dayCycle);
  refreshContractHUD();
  scene.redraw();
}

await init();
