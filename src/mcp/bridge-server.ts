import { IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'crypto';
import { BridgeMessage, BridgeMessageType, BridgeResponse } from '../types/index.js';

export interface BridgeServerOptions {
  port?: number;
  host?: string;
  defaultTimeoutMs?: number;
  sessionId?: string;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timer: NodeJS.Timeout;
}

export class BridgeServer {
  public readonly sessionId: string;

  private wss: WebSocketServer | null = null;
  private extensionSockets: Set<WebSocket> = new Set();
  private mcpClientSockets: Set<WebSocket> = new Set();
  private requestOrigins: Map<string, WebSocket> = new Map();
  private clientWs: WebSocket | null = null;
  private isClientMode = false;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pendingRequests: Map<string, PendingRequest> = new Map();
  private port: number;
  private host: string;
  private defaultTimeoutMs: number;

  constructor(options?: BridgeServerOptions) {
    this.port = options?.port ?? 18888;
    this.host = options?.host ?? '0.0.0.0';
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? 20000;
    this.sessionId = options?.sessionId ?? randomUUID();
  }

  /**
   * Starts the WebSocket bridge server or connects as an MCP client if port is already bound.
   */
  public async start(): Promise<void> {
    this.stopped = false;
    if (this.wss || this.clientWs) return;

    try {
      await this.startServer();
    } catch (err: any) {
      if (err.code === 'EADDRINUSE') {
        console.error(
          `[Antigravity MCP Bridge] Port ${this.port} in use. Connecting as client (session ${this.sessionId.slice(0, 8)})...`
        );
        await this.connectAsClient();
      } else {
        throw err;
      }
    }
  }

  private startServer(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const wss = new WebSocketServer({
          port: this.port,
          host: this.host
        });

        wss.on('listening', () => {
          this.wss = wss;
          this.isClientMode = false;
          console.error(
            `[Antigravity MCP Bridge] Server listening on ws://${this.host}:${this.port} (session ${this.sessionId.slice(0, 8)})`
          );
          resolve();
        });

        wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
          const isMcpClient = req.url?.includes('role=mcp-client') ?? false;

          if (isMcpClient) {
            this.mcpClientSockets.add(ws);
          } else {
            this.extensionSockets.add(ws);
          }

          ws.on('message', (data: Buffer | string) => {
            const raw = data.toString();
            if (isMcpClient) {
              this.handleMcpClientMessage(ws, raw);
            } else {
              this.handleExtensionMessage(raw);
            }
          });

          ws.on('close', () => {
            this.extensionSockets.delete(ws);
            this.mcpClientSockets.delete(ws);
            for (const [reqId, origin] of this.requestOrigins.entries()) {
              if (origin === ws) this.requestOrigins.delete(reqId);
            }
          });

          ws.on('error', (err) => {
            console.error('[Antigravity MCP Bridge] WebSocket socket error:', err);
            this.extensionSockets.delete(ws);
            this.mcpClientSockets.delete(ws);
          });
        });

        wss.on('error', (err: any) => {
          reject(err);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  private handleMcpClientMessage(clientWs: WebSocket, raw: string): void {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg.id) return;

    const extSocket = this.getExtensionSocket();
    if (!extSocket) {
      const errorResp: BridgeResponse = {
        id: msg.id,
        success: false,
        error:
          'No active browser extension connected to Aether Bridge. Ensure Chrome/Firefox is open with Aether Browser Bridge enabled.'
      };
      try {
        clientWs.send(JSON.stringify(errorResp));
      } catch {}
      return;
    }

    this.requestOrigins.set(msg.id, clientWs);
    try {
      extSocket.send(raw);
    } catch (err) {
      this.requestOrigins.delete(msg.id);
      const errorResp: BridgeResponse = {
        id: msg.id,
        success: false,
        error: `Failed to forward request to browser extension: ${err}`
      };
      try {
        clientWs.send(JSON.stringify(errorResp));
      } catch {}
    }
  }

  private handleExtensionMessage(raw: string): void {
    let response: BridgeResponse;
    try {
      response = JSON.parse(raw);
    } catch {
      return;
    }
    if (!response.id) return;

    // 1. Check if this response belongs to a connected peer MCP client
    const originClient = this.requestOrigins.get(response.id);
    if (originClient) {
      this.requestOrigins.delete(response.id);
      if (originClient.readyState === WebSocket.OPEN) {
        try {
          originClient.send(raw);
        } catch {}
      }
      return;
    }

    // 2. Otherwise resolve host's own pending request
    this.resolvePendingRequest(response);
  }

  private connectAsClient(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.isClientMode = true;
      const targetHost = this.host === '0.0.0.0' ? '127.0.0.1' : this.host;
      const ws = new WebSocket(`ws://${targetHost}:${this.port}/?role=mcp-client&session=${encodeURIComponent(this.sessionId)}`);

      let settled = false;

      ws.on('open', () => {
        this.clientWs = ws;
        settled = true;
        console.error(
          `[Antigravity MCP Bridge] Connected as client to existing bridge on port ${this.port} (session ${this.sessionId.slice(0, 8)})`
        );
        resolve();
      });

      ws.on('message', (data: Buffer | string) => {
        this.handleIncomingClientMessage(data.toString());
      });

      ws.on('close', () => {
        if (this.clientWs === ws) {
          this.clientWs = null;
        }
        if (!this.stopped) {
          this.scheduleFailoverReconnect();
        }
      });

      ws.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    });
  }

  /**
   * When the host bridge process exits, automatically promote to host or reconnect to the new host.
   */
  private scheduleFailoverReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.stopped || this.wss || this.clientWs) return;
      try {
        await this.start();
      } catch {
        this.scheduleFailoverReconnect();
      }
    }, 300);
  }

  /**
   * Stops the server or client connection.
   */
  public async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(new Error('Bridge server stopping'));
      this.pendingRequests.delete(id);
    }

    this.requestOrigins.clear();

    if (this.clientWs) {
      this.clientWs.close();
      this.clientWs = null;
    }

    for (const ws of this.extensionSockets) {
      ws.close();
    }
    this.extensionSockets.clear();

    for (const ws of this.mcpClientSockets) {
      ws.close();
    }
    this.mcpClientSockets.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }
  }

  public isConnected(): boolean {
    if (this.isClientMode) {
      return this.clientWs !== null && this.clientWs.readyState === WebSocket.OPEN;
    }
    return this.getExtensionSocket() !== null;
  }

  public async waitForSocket(timeoutMs = 5000): Promise<WebSocket> {
    const existing = this.getOutboundSocket();
    if (existing) return existing;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            'No active browser extension connected within timeout. Please ensure Chrome or Firefox is open with the Aether Browser Bridge extension enabled.'
          )
        );
      }, timeoutMs);

      const checkInterval = setInterval(() => {
        const socket = this.getOutboundSocket();
        if (socket) {
          cleanup();
          resolve(socket);
        }
      }, 100);

      const cleanup = () => {
        clearTimeout(timer);
        clearInterval(checkInterval);
      };
    });
  }

  public async sendRequest<T = any>(
    type: BridgeMessageType,
    payload?: any,
    timeoutMs?: number
  ): Promise<T> {
    const socket = await this.waitForSocket(Math.min(timeoutMs ?? 5000, 6000));

    const id = randomUUID();
    const message: BridgeMessage = {
      id,
      sessionId: this.sessionId,
      type,
      payload
    };
    const timeout = timeoutMs ?? this.defaultTimeoutMs;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Timeout (${timeout}ms) waiting for response from browser extension for ${type}`));
      }, timeout);

      this.pendingRequests.set(id, { resolve, reject, timer });

      try {
        socket.send(JSON.stringify(message));
      } catch (sendErr) {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(new Error(`Failed to send message to browser extension: ${sendErr}`));
      }
    });
  }

  private getExtensionSocket(): WebSocket | null {
    for (const ws of this.extensionSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        return ws;
      }
    }
    return null;
  }

  private getOutboundSocket(): WebSocket | null {
    if (this.isClientMode) {
      return this.clientWs && this.clientWs.readyState === WebSocket.OPEN ? this.clientWs : null;
    }
    return this.getExtensionSocket();
  }

  private handleIncomingClientMessage(raw: string): void {
    try {
      const response: BridgeResponse = JSON.parse(raw);
      if (!response.id) return;
      this.resolvePendingRequest(response);
    } catch {
      // Ignore parse errors
    }
  }

  private resolvePendingRequest(response: BridgeResponse): void {
    const pending = this.pendingRequests.get(response.id);
    if (!pending) return;

    clearTimeout(pending.timer);
    this.pendingRequests.delete(response.id);

    if (response.success) {
      pending.resolve(response.data);
    } else {
      pending.reject(new Error(response.error || 'Unknown error from browser extension'));
    }
  }
}
