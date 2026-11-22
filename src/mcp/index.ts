#!/usr/bin/env node
import { readFileSync, realpathSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from '@modelcontextprotocol/sdk/types.js';
import { BridgeServer } from './bridge-server.js';
import { MCP_TOOLS } from './tools.js';
import {
  BrowserAction,
  CloseTabOptions,
  CloseTabResult,
  DOMSerializerOptions,
  DOMSnapshot,
  NavigationOptions,
  ScreenshotOptions,
  ScreenshotResult,
  TabInfo
} from '../types/index.js';

function loadPackageVersion(): string {
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const pkgPath = resolve(dir, '../../package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    if (typeof pkg.version === 'string') return pkg.version;
  } catch {
    // Fallback if package.json cannot be read
  }
  return '0.1.2';
}

const SERVER_VERSION = loadPackageVersion();

export async function createMcpServer(bridgeServer?: BridgeServer): Promise<Server> {
  const bridge = bridgeServer ?? new BridgeServer();
  await bridge.start();

  const server = new Server(
    {
      name: 'aether-browser-mcp',
      version: SERVER_VERSION
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: MCP_TOOLS
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      switch (name) {
        case 'get_active_tab': {
          const options = args as DOMSerializerOptions | undefined;
          const snapshot = await bridge.sendRequest<DOMSnapshot>('GET_DOM_SNAPSHOT', options);
          return {
            content: [{ type: 'text', text: snapshot.markdown }]
          };
        }

        case 'interact_element': {
          const action = args as unknown as BrowserAction;
          const result = await bridge.sendRequest<any>('EXECUTE_ACTION', action);

          let snapshotText = '';
          try {
            const freshSnapshot = await bridge.sendRequest<DOMSnapshot>(
              'GET_DOM_SNAPSHOT',
              { tabId: action.tabId, viewportOnly: false },
              5000
            );
            snapshotText = `\n\n### Updated Page State:\n${freshSnapshot.markdown}`;
          } catch {
            // Snapshot refresh optional
          }

          return {
            content: [
              {
                type: 'text',
                text: `Action Result: ${JSON.stringify(result, null, 2)}${snapshotText}`
              }
            ]
          };
        }

        case 'capture_viewport': {
          const options = (args || {}) as ScreenshotOptions;
          const screenshot = await bridge.sendRequest<ScreenshotResult>('CAPTURE_VIEWPORT', options);

          return {
            content: [
              {
                type: 'text',
                text: `Captured viewport screenshot (${screenshot.mimeType}, ${screenshot.width ?? '?'}x${screenshot.height ?? '?'})`
              },
              {
                type: 'image',
                data: screenshot.dataUrl.replace(/^data:image\/\w+;base64,/, ''),
                mimeType: screenshot.mimeType
              }
            ]
          };
        }

        case 'navigate_tab': {
          const nav = args as unknown as NavigationOptions;
          const navResult = await bridge.sendRequest<any>('NAVIGATE', nav, 25000);
          const snapshot = await bridge.sendRequest<DOMSnapshot>(
            'GET_DOM_SNAPSHOT',
            navResult?.tabId ? { tabId: navResult.tabId } : {},
            10000
          );

          const tabLabel = navResult?.tabId ? ` (tabId: ${navResult.tabId})` : '';
          return {
            content: [
              {
                type: 'text',
                text: `Navigated to ${nav.url}${tabLabel}\n\n${snapshot.markdown}`
              }
            ]
          };
        }

        case 'close_tab': {
          const options = (args || {}) as CloseTabOptions;
          const result = await bridge.sendRequest<CloseTabResult>('CLOSE_TAB', options);
          return {
            content: [
              {
                type: 'text',
                text: `Closed tab(s): [${result.closedTabIds.join(', ')}]. Remaining agent tabs: ${result.remainingAgentTabs}.`
              }
            ]
          };
        }

        case 'get_browser_status': {
          const tabInfo = await bridge.sendRequest<TabInfo>('GET_TAB_INFO', args || {});
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    connected: bridge.isConnected(),
                    sessionId: bridge.sessionId,
                    activeTab: tabInfo,
                    version: SERVER_VERSION
                  },
                  null,
                  2
                )
              }
            ]
          };
        }

        default:
          throw new Error(`Unknown tool name: ${name}`);
      }
    } catch (err: any) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `[Antigravity Browser Bridge Error]: ${err?.message || String(err)}`
          }
        ]
      };
    }
  });

  return server;
}

function isDirectCliInvocation(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return (
      process.argv[1].endsWith('mcp/index.js') ||
      process.argv[1].endsWith('mcp\\index.js')
    );
  }
}

async function main() {
  const bridge = new BridgeServer();
  const server = await createMcpServer(bridge);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[Antigravity MCP Bridge] Server running on stdio');
}

if (isDirectCliInvocation()) {
  main().catch((err) => {
    console.error('[Antigravity MCP Bridge] Fatal startup error:', err);
    process.exit(1);
  });
}
