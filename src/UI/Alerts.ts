import type { Application } from "pixi.js";
import type { CanvasRenderer } from "../Modules/Canvas";

export type AlertType = "error" | "warning" | "success" | "info" | "reboot";

const HACK_MESSAGES = [
  "Взлом! Кажется это была не картинка.",
  "Взлом! Пароль был '123456'?",
  "Взлом! !#&$^YWDCTT&&#@&.",
  "Взлом! У вас в 21 порт дует!",
  "Взлом! sudo rm -rf /",
  "Взлом! Я тебя люблю!",
  "Взлом! Может поставить Фаервол?",
];

const NO_INTERNET_MESSAGES = [
  "Опять? Как мне работать без интернета?",
  "У меня 1С не грузится! Нет доступа в Интернет!",
  "Почта не грузится! Где интернет?",
  "Айтишники! Почините интернет!",
];

const NO_SERVER_MESSAGES = [
  "Сервер не отвечает! База недоступна!",
  "Нет связи с сервером! Работа встала.",
  "Внутренний портал отвалился!",
  "А где сервер?",
];

export class AlertsManager {
  constructor(
    private app: Application,
    private scene: CanvasRenderer,
  ) {}

  private createPopup(
    message: string,
    screenX: number,
    screenY: number,
    type: AlertType,
  ): void {
    const popup = document.createElement("div");
    popup.className = `alert-popup alert-${type}`;
    popup.innerText = message;
    popup.style.left = `${screenX}px`;
    popup.style.top = `${screenY}px`;
    document.body.appendChild(popup);
    setTimeout(() => popup.remove(), 2000);
  }

  public showScreenAlert(
    message: string,
    screenX: number,
    screenY: number,
    type: AlertType = "error",
  ): void {
    this.createPopup(message, screenX, screenY - 20, type);
  }

  public showWorldAlert(
    message: string,
    worldX: number,
    worldY: number,
    type: AlertType = "success",
  ): void {
    const screenPos = this.scene.camera.worldToScreen(
      worldX,
      worldY,
      this.app.screen.width,
      this.app.screen.height,
    );
    this.createPopup(message, screenPos.x, screenPos.y - 50, type);
  }

  public getRandomHackMessage(): string {
    return HACK_MESSAGES[Math.floor(Math.random() * HACK_MESSAGES.length)];
  }
  public getRandomNoInternetMessage(): string {
    return NO_INTERNET_MESSAGES[
      Math.floor(Math.random() * NO_INTERNET_MESSAGES.length)
    ];
  }

  public getRandomNoServerMessage(): string {
    return NO_SERVER_MESSAGES[
      Math.floor(Math.random() * NO_SERVER_MESSAGES.length)
    ];
  }
}
