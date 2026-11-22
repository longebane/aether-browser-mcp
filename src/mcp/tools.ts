import { Tool } from '@modelcontextprotocol/sdk/types.js';

export const GET_ACTIVE_TAB_TOOL: Tool = {
  name: 'get_active_tab',
  description:
    'Fetches the active browser tab and returns a compact, token-pruned numbered Markdown snapshot (<1,000 tokens). Interactive elements (links, buttons, inputs, selects, textareas) are indexed with [1], [2], [3], etc. for subsequent interaction.',
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'number',
        description: 'Optional tab ID to inspect. Defaults to this agent session tab (or active browser tab if none).'
      },
      inspectActive: {
        type: 'boolean',
        description: 'If true, inspects the browser window currently active tab instead of this session tab.'
      },
      viewportOnly: {
        type: 'boolean',
        description: 'If true, only serializes elements currently visible within the viewport.'
      },
      filterHidden: {
        type: 'boolean',
        description: 'If true (default), prunes hidden/invisible elements.'
      },
      maxDepth: {
        type: 'number',
        description: 'Maximum DOM tree depth to traverse (default: 32).'
      }
    }
  }
};

export const INTERACT_ELEMENT_TOOL: Tool = {
  name: 'interact_element',
  description:
    'Executes a high-fidelity synthetic user action (click, type, select, scroll, hover, press_key, clear) on an element ID ([1], [2], etc.) from the active DOM snapshot.',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['click', 'type', 'select', 'scroll', 'hover', 'press_key', 'focus', 'clear'],
        description: 'The browser interaction type.'
      },
      tabId: {
        type: 'number',
        description: 'Optional tab ID to target. Defaults to this agent session tab.'
      },
      elementId: {
        type: 'number',
        description: 'The numeric ID [N] of the target interactive element.'
      },
      text: {
        type: 'string',
        description: 'Text string to type (for type action) or key name (for press_key action).'
      },
      value: {
        type: 'string',
        description: 'Target value or text to select for <select> elements or form inputs.'
      },
      clearExisting: {
        type: 'boolean',
        description: 'If true (default), clears existing input value before typing.'
      },
      pressEnter: {
        type: 'boolean',
        description: 'If true, simulates pressing Enter after typing.'
      },
      key: {
        type: 'string',
        description: 'Specific key to press (e.g., Enter, Tab, Escape, ArrowDown).'
      },
      scrollDirection: {
        type: 'string',
        enum: ['up', 'down', 'top', 'bottom'],
        description: 'Direction to scroll the page or target element.'
      },
      scrollAmount: {
        type: 'number',
        description: 'Number of pixels to scroll (default: 500).'
      }
    },
    required: ['action']
  }
};

export const CAPTURE_VIEWPORT_TOOL: Tool = {
  name: 'capture_viewport',
  description:
    'Captures a visual screenshot of the current active browser viewport and returns base64 image data.',
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'number',
        description: 'Optional tab ID to capture. Defaults to this agent session tab.'
      },
      format: {
        type: 'string',
        enum: ['png', 'jpeg'],
        description: 'Image format (default: png).'
      },
      quality: {
        type: 'number',
        description: 'Image quality 1-100 (for jpeg format, default: 80).'
      }
    }
  }
};

export const NAVIGATE_TAB_TOOL: Tool = {
  name: 'navigate_tab',
  description:
    'Navigates the agent browser tab to a target URL or opens a new tab. By default browses silently in the background without stealing focus from the user.',
  inputSchema: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'The full URL to navigate to (e.g. https://github.com).'
      },
      newTab: {
        type: 'boolean',
        description:
          'If true, opens the URL in a new tab inside the agent group instead of reusing the current agent tab (default: false).'
      },
      active: {
        type: 'boolean',
        description:
          'If true, focuses the tab into the foreground. Default: false (stays in background without interrupting the user).'
      }
    },
    required: ['url']
  }
};

export const CLOSE_TAB_TOOL: Tool = {
  name: 'close_tab',
  description:
    'Closes the active agent browser tab or cleans up all agent tabs after a job is complete, preventing browser tab clutter.',
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'number',
        description: 'Optional numeric ID of a specific tab to close. If omitted, closes the current agent tab.'
      },
      allAgentTabs: {
        type: 'boolean',
        description:
          'If true, closes all tabs in the Aether Agent tab group and cleans up the group (default: false).'
      }
    }
  }
};

export const GET_BROWSER_STATUS_TOOL: Tool = {
  name: 'get_browser_status',
  description:
    'Checks connection status between the MCP server and the browser extension, returning active tab metadata.',
  inputSchema: {
    type: 'object',
    properties: {}
  }
};

export const MCP_TOOLS: Tool[] = [
  GET_ACTIVE_TAB_TOOL,
  INTERACT_ELEMENT_TOOL,
  CAPTURE_VIEWPORT_TOOL,
  NAVIGATE_TAB_TOOL,
  CLOSE_TAB_TOOL,
  GET_BROWSER_STATUS_TOOL
];
