#!/usr/bin/env node

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { stat } from "node:fs/promises";

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(path: string): Promise<Record<string, unknown>> {
  try {
    const content = await readFile(path, "utf-8");
    return JSON.parse(content);
  } catch {
    return {};
  }
}

async function writeJsonFile(path: string, data: Record<string, unknown>): Promise<void> {
  const dir = join(path, "..");
  await mkdir(dir, { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

function getClaudeSettingsPath(): string {
  return join(homedir(), ".claude", "settings.json");
}

function getClaudeDesktopConfigPath(): string {
  const platform = process.platform;
  if (platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json");
  } else if (platform === "win32") {
    return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  } else {
    return join(homedir(), ".config", "Claude", "claude_desktop_config.json");
  }
}

async function setup(wikiPath: string, options: { claudeDesktop?: boolean }) {
  const absoluteWikiPath = resolve(wikiPath);

  console.log(`\nMind Wiki MCP Setup`);
  console.log(`───────────────────`);
  console.log(`Wiki path: ${absoluteWikiPath}\n`);

  // 1. Register in Claude Code settings
  const claudeSettingsPath = getClaudeSettingsPath();
  const claudeSettings = await readJsonFile(claudeSettingsPath);

  if (!claudeSettings.mcpServers) {
    claudeSettings.mcpServers = {};
  }

  const mcpServers = claudeSettings.mcpServers as Record<string, unknown>;
  mcpServers["mind-wiki"] = {
    command: "npx",
    args: ["-y", "mind-wiki-mcp"],
    env: {
      MIND_WIKI_PATH: absoluteWikiPath,
    },
  };

  await writeJsonFile(claudeSettingsPath, claudeSettings);
  console.log(`[ok] Registered in Claude Code: ${claudeSettingsPath}`);

  // 2. Optionally register in Claude Desktop
  if (options.claudeDesktop) {
    const desktopConfigPath = getClaudeDesktopConfigPath();
    const desktopConfig = await readJsonFile(desktopConfigPath);

    if (!desktopConfig.mcpServers) {
      desktopConfig.mcpServers = {};
    }

    const desktopMcpServers = desktopConfig.mcpServers as Record<string, unknown>;
    desktopMcpServers["mind-wiki"] = {
      command: "npx",
      args: ["-y", "mind-wiki-mcp"],
      env: {
        MIND_WIKI_PATH: absoluteWikiPath,
      },
    };

    await writeJsonFile(desktopConfigPath, desktopConfig);
    console.log(`[ok] Registered in Claude Desktop: ${desktopConfigPath}`);
  }

  console.log(`\nDone! The mind-wiki MCP server is now available.`);
  console.log(`\nTools available in any Claude Code session or Claude Desktop:`);
  console.log(`  - mind_query    Search your wiki`);
  console.log(`  - mind_stats    Wiki dashboard`);
  console.log(`  - mind_lint     Health check`);
  console.log(`  - mind_review   Review queue`);
  console.log(`  - mind_index    Read the index`);
  console.log(`  - mind_log      Activity log`);
  console.log(`  - mind_init     Initialize wiki structure`);
  console.log(`  - mind_pages    List/filter pages`);

  if (!options.claudeDesktop) {
    console.log(`\nTip: Run with --claude-desktop to also register in Claude Desktop.`);
  }
}

async function uninstall() {
  console.log(`\nMind Wiki MCP Uninstall`);
  console.log(`──────────────────────\n`);

  // Remove from Claude Code
  const claudeSettingsPath = getClaudeSettingsPath();
  const claudeSettings = await readJsonFile(claudeSettingsPath);
  const mcpServers = (claudeSettings.mcpServers || {}) as Record<string, unknown>;
  if ("mind-wiki" in mcpServers) {
    delete mcpServers["mind-wiki"];
    await writeJsonFile(claudeSettingsPath, claudeSettings);
    console.log(`[ok] Removed from Claude Code settings`);
  } else {
    console.log(`[--] Not found in Claude Code settings`);
  }

  // Remove from Claude Desktop
  const desktopConfigPath = getClaudeDesktopConfigPath();
  if (await exists(desktopConfigPath)) {
    const desktopConfig = await readJsonFile(desktopConfigPath);
    const desktopMcpServers = (desktopConfig.mcpServers || {}) as Record<string, unknown>;
    if ("mind-wiki" in desktopMcpServers) {
      delete desktopMcpServers["mind-wiki"];
      await writeJsonFile(desktopConfigPath, desktopConfig);
      console.log(`[ok] Removed from Claude Desktop settings`);
    } else {
      console.log(`[--] Not found in Claude Desktop settings`);
    }
  }

  console.log(`\nDone! Mind Wiki MCP server has been unregistered.`);
}

function printHelp() {
  console.log(`
mind-wiki-mcp — MCP server for mind-wiki

Usage:
  npx mind-wiki-mcp setup <wiki-path>              Register MCP server in Claude Code
  npx mind-wiki-mcp setup <wiki-path> --claude-desktop  Also register in Claude Desktop
  npx mind-wiki-mcp uninstall                       Remove MCP server registrations
  npx mind-wiki-mcp --help                          Show this help

The MCP server exposes your mind-wiki to any MCP-compatible client,
so you can query, lint, review, and browse your wiki from any directory.

Environment:
  MIND_WIKI_PATH    Path to your wiki root (set automatically by setup)
`);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === "--help" || command === "-h") {
    printHelp();
    process.exit(0);
  }

  if (command === "setup") {
    const wikiPath = args[1];
    if (!wikiPath) {
      console.error("Error: Please provide the wiki path.\n");
      console.error("Usage: npx mind-wiki-mcp setup <wiki-path>");
      console.error("Example: npx mind-wiki-mcp setup ~/dev/JP-MIND");
      process.exit(1);
    }
    const claudeDesktop = args.includes("--claude-desktop");
    await setup(wikiPath, { claudeDesktop });
  } else if (command === "uninstall") {
    await uninstall();
  } else {
    console.error(`Unknown command: ${command}`);
    printHelp();
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("Error:", error.message);
  process.exit(1);
});
