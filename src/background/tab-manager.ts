import { CloseTabOptions, CloseTabResult } from '../types/index.js';

const AGENT_TAB_GROUP_TITLE = '⚡ Aether Agent';

export class TabManager {
  public lastAgentTabId: number | null = null;
  public lastAgentGroupId: number | null = null;

  private async getSavedAgentGroupId(): Promise<number | null> {
    try {
      if (typeof chrome.storage?.local !== 'undefined') {
        const data = await chrome.storage.local.get('agentGroupId');
        return typeof data.agentGroupId === 'number' ? data.agentGroupId : null;
      }
    } catch {}
    return null;
  }

  private async setSavedAgentGroupId(id: number | null): Promise<void> {
    this.lastAgentGroupId = id;
    try {
      if (typeof chrome.storage?.local !== 'undefined') {
        if (id === null) {
          await chrome.storage.local.remove('agentGroupId');
        } else {
          await chrome.storage.local.set({ agentGroupId: id });
        }
      }
    } catch {}
  }

  public async getActiveTab(): Promise<chrome.tabs.Tab> {
    const queries: chrome.tabs.QueryInfo[] = [
      { active: true, lastFocusedWindow: true },
      { active: true, currentWindow: true },
      { active: true }
    ];

    for (const query of queries) {
      const tabs = await chrome.tabs.query(query);
      if (tabs && tabs.length > 0 && tabs[0].id) {
        return tabs[0];
      }
    }

    throw new Error('No active browser tab found');
  }

  public async findExistingAgentGroup(preferredWindowId?: number): Promise<chrome.tabGroups.TabGroup | null> {
    if (typeof chrome.tabGroups === 'undefined' || !chrome.tabGroups.query) return null;

    try {
      const allGroups = await chrome.tabGroups.query({});
      if (!allGroups || allGroups.length === 0) {
        await this.setSavedAgentGroupId(null);
        return null;
      }

      const isAgentGroup = (g: chrome.tabGroups.TabGroup) => {
        const t = (g.title || '').toLowerCase().trim();
        return (
          t.includes('aether') ||
          t.includes('antigravity') ||
          t.includes('agent') ||
          t === '⚡ aether agent' ||
          t === '⚡ antigravity agent'
        );
      };

      const savedId = this.lastAgentGroupId ?? (await this.getSavedAgentGroupId());
      if (savedId !== null) {
        const byId = allGroups.find((g) => g.id === savedId);
        if (byId) {
          const tabs = await chrome.tabs.query({ groupId: byId.id });
          if (tabs && tabs.length > 0) {
            this.lastAgentGroupId = byId.id;
            return byId;
          }
        }
      }

      if (preferredWindowId) {
        const windowMatch = allGroups.find((g) => g.windowId === preferredWindowId && isAgentGroup(g));
        if (windowMatch) {
          const tabs = await chrome.tabs.query({ groupId: windowMatch.id });
          if (tabs && tabs.length > 0) {
            await this.setSavedAgentGroupId(windowMatch.id);
            return windowMatch;
          }
        }
      }

      for (const group of allGroups.filter(isAgentGroup)) {
        const tabs = await chrome.tabs.query({ groupId: group.id });
        if (tabs && tabs.length > 0) {
          await this.setSavedAgentGroupId(group.id);
          return group;
        }
      }
    } catch (err) {
      console.warn('[Aether Bridge] Tab group query failed:', err);
    }

    return null;
  }

  public async getOrCreateAgentTab(
    url: string,
    makeActive = false,
    forceNewTab = false,
    customGroupTitle?: string
  ): Promise<chrome.tabs.Tab> {
    const groupTitle = customGroupTitle || AGENT_TAB_GROUP_TITLE;

    let targetWindowId: number | undefined;
    try {
      const [focused] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      targetWindowId = focused?.windowId;
    } catch {}

    const agentGroup = await this.findExistingAgentGroup(targetWindowId);
    const windowId = agentGroup ? agentGroup.windowId : targetWindowId;

    if (agentGroup && !forceNewTab) {
      try {
        const groupTabs = await chrome.tabs.query({ groupId: agentGroup.id });
        if (groupTabs && groupTabs.length > 0) {
          const targetTab = groupTabs.find((t) => t.active) || groupTabs[0];
          const updateOpts: chrome.tabs.UpdateProperties = { url };
          if (makeActive) updateOpts.active = true;

          const updated = (await chrome.tabs.update(targetTab.id!, updateOpts)) ?? targetTab;
          this.lastAgentTabId = updated.id ?? targetTab.id!;
          await this.setSavedAgentGroupId(agentGroup.id);
          return updated;
        }
      } catch {}
    }

    const createOpts: chrome.tabs.CreateProperties = { url, active: makeActive };
    if (windowId) createOpts.windowId = windowId;

    const newTab = await chrome.tabs.create(createOpts);
    this.lastAgentTabId = newTab.id!;

    if (typeof chrome.tabs.group === 'function' && newTab.id) {
      try {
        let groupId: number;
        if (agentGroup) {
          try {
            groupId = await chrome.tabs.group({ tabIds: [newTab.id], groupId: agentGroup.id });
          } catch {
            groupId = await chrome.tabs.group({ tabIds: [newTab.id] });
          }
        } else {
          groupId = await chrome.tabs.group({ tabIds: [newTab.id] });
        }

        await this.setSavedAgentGroupId(groupId);

        if (typeof chrome.tabGroups !== 'undefined' && chrome.tabGroups.update) {
          await chrome.tabGroups.update(groupId, {
            title: groupTitle,
            color: 'cyan',
            collapsed: false
          });
        }
      } catch (groupErr) {
        console.warn('[Aether Bridge] Grouping tab failed:', groupErr);
      }
    }

    return newTab;
  }

  public async resolveTargetTab(requestedTabId?: number): Promise<chrome.tabs.Tab> {
    if (requestedTabId) {
      try {
        const tab = await chrome.tabs.get(requestedTabId);
        if (tab) return tab;
      } catch {}
    }

    if (this.lastAgentTabId) {
      try {
        const tab = await chrome.tabs.get(this.lastAgentTabId);
        if (tab && !tab.discarded) return tab;
      } catch {
        this.lastAgentTabId = null;
      }
    }

    const agentGroup = await this.findExistingAgentGroup();
    if (agentGroup) {
      try {
        const groupTabs = await chrome.tabs.query({ groupId: agentGroup.id });
        if (groupTabs && groupTabs.length > 0) {
          const targetTab = groupTabs.find((t) => t.active) || groupTabs[0];
          this.lastAgentTabId = targetTab.id!;
          return targetTab;
        }
      } catch {}
    }

    return await this.getActiveTab();
  }

  public async closeTabs(payload: CloseTabOptions, forceAll: boolean): Promise<CloseTabResult> {
    const closedIds: number[] = [];

    if (payload.allAgentTabs || forceAll) {
      const agentGroup = await this.findExistingAgentGroup();
      if (agentGroup) {
        try {
          const groupTabs = await chrome.tabs.query({ groupId: agentGroup.id });
          for (const t of groupTabs) {
            if (t.id) {
              await chrome.tabs.remove(t.id);
              closedIds.push(t.id);
            }
          }
        } catch {}
      }
      if (this.lastAgentTabId && !closedIds.includes(this.lastAgentTabId)) {
        try {
          await chrome.tabs.remove(this.lastAgentTabId);
          closedIds.push(this.lastAgentTabId);
        } catch {}
      }
      this.lastAgentTabId = null;
      await this.setSavedAgentGroupId(null);
    } else {
      const targetTab = payload.tabId
        ? await chrome.tabs.get(payload.tabId).catch(() => null)
        : await this.resolveTargetTab().catch(() => null);

      if (targetTab?.id) {
        await chrome.tabs.remove(targetTab.id);
        closedIds.push(targetTab.id);
        if (this.lastAgentTabId === targetTab.id) {
          this.lastAgentTabId = null;
        }
      }
    }

    let remainingCount = 0;
    const currentGroup = await this.findExistingAgentGroup();
    if (currentGroup) {
      try {
        const remainingTabs = await chrome.tabs.query({ groupId: currentGroup.id });
        remainingCount = remainingTabs.length;
        if (remainingCount === 0) {
          await this.setSavedAgentGroupId(null);
        }
      } catch {}
    }

    return {
      closedTabIds: closedIds,
      remainingAgentTabs: remainingCount
    };
  }

  public async ensureContentScriptInjected(tabId: number): Promise<void> {
    try {
      const pingResp = await chrome.tabs.sendMessage(tabId, { type: 'PING' });
      if (pingResp?.data?.status === 'ok') return;
    } catch {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content.js']
        });
      } catch (injectErr) {
        throw new Error(`Failed to inject content script into tab ${tabId}: ${injectErr}`);
      }
    }
  }

  public waitForTabComplete(tabId: number, timeoutMs = 15000): Promise<void> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
      };

      const listener = (id: number, changeInfo: chrome.tabs.TabChangeInfo) => {
        if (id === tabId && changeInfo.status === 'complete') {
          cleanup();
          resolve();
        }
      };

      timer = setTimeout(() => {
        cleanup();
        resolve();
      }, timeoutMs);

      chrome.tabs.onUpdated.addListener(listener);
    });
  }
}
