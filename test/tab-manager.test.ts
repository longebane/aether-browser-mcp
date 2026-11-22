import { describe, it, expect, beforeEach } from 'vitest';
import { TabManager } from '../src/background/tab-manager.js';

interface MockTab {
  id: number;
  url: string;
  title: string;
  active: boolean;
  windowId: number;
  groupId: number;
  discarded?: boolean;
}

describe('TabManager Multi-Agent Session Isolation', () => {
  let tabs: Map<number, MockTab>;
  let nextTabId: number;
  let manager: TabManager;

  beforeEach(() => {
    tabs = new Map<number, MockTab>([
      [1, { id: 1, url: 'https://user-tab.example', title: 'User Tab', active: true, windowId: 1, groupId: -1 }]
    ]);
    nextTabId = 10;

    (globalThis as any).chrome = {
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {},
          remove: async () => {}
        }
      },
      tabGroups: {
        query: async () => {
          const grouped = Array.from(tabs.values()).some((t) => t.groupId === 99);
          return grouped ? [{ id: 99, title: '⚡ Aether Agent', windowId: 1 }] : [];
        },
        update: async () => {}
      },
      tabs: {
        query: async (q: any) => {
          return Array.from(tabs.values()).filter((t) => {
            if (q.active !== undefined && t.active !== q.active) return false;
            if (q.groupId !== undefined && t.groupId !== q.groupId) return false;
            return true;
          });
        },
        get: async (id: number) => {
          const tab = tabs.get(id);
          if (!tab) throw new Error(`No tab with id ${id}`);
          return tab;
        },
        create: async (opts: any) => {
          const id = nextTabId++;
          const tab: MockTab = {
            id,
            url: opts.url || 'about:blank',
            title: opts.url || '',
            active: Boolean(opts.active),
            windowId: opts.windowId ?? 1,
            groupId: -1
          };
          tabs.set(id, tab);
          return tab;
        },
        update: async (id: number, opts: any) => {
          const tab = tabs.get(id);
          if (!tab) throw new Error(`No tab with id ${id}`);
          if (opts.url) tab.url = opts.url;
          if (opts.active !== undefined) tab.active = opts.active;
          return tab;
        },
        group: async ({ tabIds }: { tabIds: number[] }) => {
          for (const id of tabIds) {
            const tab = tabs.get(id);
            if (tab) tab.groupId = 99;
          }
          return 99;
        },
        remove: async (id: number) => {
          tabs.delete(id);
        }
      }
    };

    manager = new TabManager();
  });

  it('gives each concurrent agent session its own dedicated tab instead of overwriting another agent tab', async () => {
    const tabA = await manager.getOrCreateAgentTab('http://ha.local:8123', false, false, undefined, 'session-a');
    const tabB = await manager.getOrCreateAgentTab('https://console.cloud.google.com', false, false, undefined, 'session-b');

    expect(tabA.id).not.toBe(tabB.id);
    expect((await manager.resolveTargetTab(undefined, 'session-a')).url).toBe('http://ha.local:8123');
    expect((await manager.resolveTargetTab(undefined, 'session-b')).url).toBe('https://console.cloud.google.com');

    // Subsequent navigation for session-a reuses session-a's tab without affecting session-b
    const tabA2 = await manager.getOrCreateAgentTab('http://ha.local:8123/profile', false, false, undefined, 'session-a');
    expect(tabA2.id).toBe(tabA.id);
    expect((await manager.resolveTargetTab(undefined, 'session-b')).url).toBe('https://console.cloud.google.com');
  });

  it('closes only the requesting session tab without disturbing other active sessions', async () => {
    const tabA = await manager.getOrCreateAgentTab('http://ha.local:8123', false, false, undefined, 'session-a');
    const tabB = await manager.getOrCreateAgentTab('https://console.cloud.google.com', false, false, undefined, 'session-b');

    const closeResult = await manager.closeTabs({}, false, 'session-a');
    expect(closeResult.closedTabIds).toEqual([tabA.id]);
    expect(closeResult.remainingAgentTabs).toBe(1);

    // Session B's tab is still alive and resolved cleanly
    const resolvedB = await manager.resolveTargetTab(undefined, 'session-b');
    expect(resolvedB.id).toBe(tabB.id);
    expect(resolvedB.url).toBe('https://console.cloud.google.com');
  });
});
