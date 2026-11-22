import {
  BridgeMessage,
  BridgeResponse,
  CloseTabOptions,
  NavigationOptions,
  ScreenshotOptions,
  ScreenshotResult,
  TabInfo
} from '../types/index.js';
import { TabManager } from './tab-manager.js';
import { BridgeTransport } from './transport.js';

const EXTENSION_VERSION = chrome.runtime.getManifest?.().version || '0.1.3';

const tabManager = new TabManager();
const transport = new BridgeTransport(handleBridgeRequest);

function buildStatusResponse(id?: string): BridgeResponse {
  return {
    id: id || 'status',
    success: true,
    data: {
      nativeConnected: transport.isNativeConnected(),
      wsConnected: transport.isWsConnected(),
      version: EXTENSION_VERSION
    }
  };
}

async function handleBridgeRequest(msg: BridgeMessage): Promise<BridgeResponse> {
  const sessionId = msg.sessionId;

  try {
    switch (msg.type) {
      case 'STATUS':
        return buildStatusResponse(msg.id);

      case 'GET_TAB_INFO': {
        const tab = await tabManager.resolveTargetTab((msg.payload as any)?.tabId, sessionId);
        const tabInfo: TabInfo = {
          tabId: tab.id!,
          url: tab.url || '',
          title: tab.title || '',
          status: tab.status,
          active: tab.active
        };
        return { id: msg.id, success: true, data: tabInfo };
      }

      case 'NAVIGATE': {
        const payload = msg.payload as NavigationOptions;
        if (!payload?.url) {
          throw new Error('Navigation requires target URL');
        }

        let tab: chrome.tabs.Tab;
        if (payload.actUponCurrentTab || payload.useCurrentTab) {
          const currentActive = await tabManager.getActiveTab();
          const updateOpts: chrome.tabs.UpdateProperties = { url: payload.url };
          if (payload.active) updateOpts.active = true;
          tab = (await chrome.tabs.update(currentActive.id!, updateOpts)) ?? currentActive;
          tabManager.bindSessionTab(sessionId, tab.id ?? currentActive.id!);
        } else {
          tab = await tabManager.getOrCreateAgentTab(
            payload.url,
            payload.active ?? false,
            payload.newTab ?? false,
            payload.groupTitle,
            sessionId
          );
        }

        await tabManager.waitForTabComplete(tab.id!);
        await tabManager.ensureContentScriptInjected(tab.id!);

        return {
          id: msg.id,
          success: true,
          data: { tabId: tab.id, url: payload.url, status: 'navigated' }
        };
      }

      case 'CLOSE_TAB':
      case 'CLEANUP_TABS': {
        const payload = (msg.payload || {}) as CloseTabOptions;
        const result = await tabManager.closeTabs(payload, msg.type === 'CLEANUP_TABS', sessionId);
        return { id: msg.id, success: true, data: result };
      }

      case 'CAPTURE_VIEWPORT': {
        const tab = await tabManager.resolveTargetTab((msg.payload as any)?.tabId, sessionId);
        const options = (msg.payload || {}) as ScreenshotOptions;
        const format = options.format === 'jpeg' ? 'jpeg' : 'png';
        const quality = format === 'jpeg' ? (options.quality ?? 80) : undefined;

        // captureVisibleTab captures the active tab of the window; briefly focus our target tab if it is in the background
        let previousActiveTabId: number | undefined;
        if (!tab.active && tab.id) {
          try {
            const [prev] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
            previousActiveTabId = prev?.id;
            await chrome.tabs.update(tab.id, { active: true });
          } catch {}
        }

        let dataUrl: string;
        try {
          dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format, quality });
        } finally {
          if (previousActiveTabId && previousActiveTabId !== tab.id) {
            try {
              await chrome.tabs.update(previousActiveTabId, { active: true });
            } catch {}
          }
        }

        const result: ScreenshotResult = {
          dataUrl,
          mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
          width: tab.width,
          height: tab.height
        };
        return { id: msg.id, success: true, data: result };
      }

      default: {
        const targetTab = (msg.payload as any)?.inspectActive
          ? await tabManager.getActiveTab()
          : await tabManager.resolveTargetTab((msg.payload as any)?.tabId, sessionId);

        const tabId = targetTab.id!;
        await tabManager.ensureContentScriptInjected(tabId);
        return (await chrome.tabs.sendMessage(tabId, msg)) as BridgeResponse;
      }
    }
  } catch (err: any) {
    return {
      id: msg.id,
      success: false,
      error: err?.message || String(err)
    };
  }
}

chrome.runtime.onMessage.addListener(
  (message: BridgeMessage, _sender, sendResponse: (res: BridgeResponse) => void) => {
    if (message.type === 'STATUS') {
      sendResponse(buildStatusResponse(message.id));
      return true;
    }

    handleBridgeRequest(message).then(sendResponse);
    return true;
  }
);

(globalThis as any).connect = () => transport.connectWebSocket();
(globalThis as any).__bridge = {
  connect: () => transport.connectWebSocket(),
  get ws() { return transport.wsClient; },
  get nativePort() { return transport.nativePort; },
  get lastAgentTabId() { return tabManager.lastAgentTabId; },
  get lastAgentGroupId() { return tabManager.lastAgentGroupId; }
};

if (typeof chrome.alarms !== 'undefined') {
  chrome.alarms.create('bridge_keepalive', { periodInMinutes: 0.25 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'bridge_keepalive') {
      transport.connectWebSocket();
    }
  });
}

chrome.tabs.onRemoved.addListener((tabId) => tabManager.handleTabRemoved(tabId));
chrome.tabs.onActivated.addListener(() => transport.connectWebSocket());
chrome.windows.onFocusChanged.addListener(() => transport.connectWebSocket());

transport.connectWebSocket();
transport.connectNativeHost();
