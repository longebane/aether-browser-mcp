import { BridgeMessage, BridgeResponse } from '../types/index.js';

const NATIVE_HOST_NAME = 'com.antigravity.browser_bridge';
const WS_BRIDGE_URL = 'ws://127.0.0.1:18888';

export type MessageHandler = (msg: BridgeMessage) => Promise<BridgeResponse>;

export class BridgeTransport {
  public nativePort: chrome.runtime.Port | null = null;
  public wsClient: WebSocket | null = null;
  private wsReconnectTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly onMessage: MessageHandler) {}

  public isWsConnected(): boolean {
    return this.wsClient !== null && this.wsClient.readyState === WebSocket.OPEN;
  }

  public isNativeConnected(): boolean {
    return this.nativePort !== null;
  }

  public connectWebSocket(): void {
    if (
      this.wsClient &&
      (this.wsClient.readyState === WebSocket.OPEN ||
        this.wsClient.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      this.wsClient = new WebSocket(WS_BRIDGE_URL);

      this.wsClient.onopen = () => {
        if (this.wsReconnectTimeout) {
          clearTimeout(this.wsReconnectTimeout);
          this.wsReconnectTimeout = null;
        }
      };

      this.wsClient.onmessage = async (event) => {
        try {
          const msg: BridgeMessage = JSON.parse(event.data);
          const response = await this.onMessage(msg);
          this.wsClient?.send(JSON.stringify(response));
        } catch (err) {
          console.error('[Aether Bridge] Failed to process message:', err);
        }
      };

      this.wsClient.onclose = () => {
        this.wsClient = null;
        this.scheduleWsReconnect();
      };

      this.wsClient.onerror = () => {
        this.wsClient?.close();
      };
    } catch {
      this.scheduleWsReconnect();
    }
  }

  public connectNativeHost(): void {
    try {
      if (typeof chrome.runtime.connectNative !== 'function') return;

      this.nativePort = chrome.runtime.connectNative(NATIVE_HOST_NAME);

      this.nativePort.onMessage.addListener(async (msg: BridgeMessage) => {
        const response = await this.onMessage(msg);
        this.nativePort?.postMessage(response);
      });

      this.nativePort.onDisconnect.addListener(() => {
        this.nativePort = null;
        setTimeout(() => this.connectNativeHost(), 5000);
      });
    } catch (err) {
      console.warn('[Aether Bridge] Native host unavailable:', err);
    }
  }

  private scheduleWsReconnect(): void {
    if (!this.wsReconnectTimeout) {
      this.wsReconnectTimeout = setTimeout(() => {
        this.wsReconnectTimeout = null;
        this.connectWebSocket();
      }, 1500);
    }
  }
}
