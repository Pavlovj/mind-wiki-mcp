#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  queryWiki,
  lintWiki,
  getReviewQueue,
  getStats,
  initWiki,
  readIndex,
  readLog,
  getAllPages,
  appendToLog,
} from "./wiki.js";

// Read version from package.json
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const pkg = JSON.parse(
  await readFile(join(__dirname, "..", "package.json"), "utf-8")
);

// Resolve wiki path from env or default
const WIKI_PATH = process.env.MIND_WIKI_PATH || process.cwd();

const server = new McpServer({
  name: pkg.name,
  version: pkg.version,
});

// Tool: Query the wiki
server.tool(
  "mind_query",
  "Search and query your mind-wiki knowledge base. Returns relevant pages with summaries, ranked by relevance. Use this to find what you know about a topic.",
  {
    query: z.string().describe("The topic or question to search for in the wiki"),
  },
  async ({ query }) => {
    const result = await queryWiki(WIKI_PATH, query);
    return { content: [{ type: "text" as const, text: result }] };
  }
);

// Tool: Get wiki stats
server.tool(
  "mind_stats",
  "Get a quick dashboard of your mind-wiki: page counts by type, domain distribution, top tags, and health warnings.",
  {},
  async () => {
    const result = await getStats(WIKI_PATH);
    return { content: [{ type: "text" as const, text: result }] };
  }
);

// Tool: Lint the wiki
server.tool(
  "mind_lint",
  "Run a health check on your mind-wiki. Finds broken links, missing frontmatter, orphan pages, tag inconsistencies, and other issues.",
  {},
  async () => {
    const result = await lintWiki(WIKI_PATH);
    const today = new Date().toISOString().split("T")[0];
    await appendToLog(WIKI_PATH, `## [${today}] lint | Lint run via MCP`);
    return { content: [{ type: "text" as const, text: result }] };
  }
);

// Tool: Review queue
server.tool(
  "mind_review",
  "Get the review queue — all wiki pages that need human verification, sorted by priority (low confidence first).",
  {},
  async () => {
    const result = await getReviewQueue(WIKI_PATH);
    return { content: [{ type: "text" as const, text: result }] };
  }
);

// Tool: Read the wiki index
server.tool(
  "mind_index",
  "Read the wiki index (L1 layer) — the catalog of all wiki pages with one-line summaries. Always read this before diving into full pages.",
  {},
  async () => {
    const index = await readIndex(WIKI_PATH);
    if (!index.trim()) {
      return {
        content: [{ type: "text" as const, text: "Wiki index is empty. Run an ingest first." }],
      };
    }
    return { content: [{ type: "text" as const, text: index }] };
  }
);

// Tool: Read the activity log
server.tool(
  "mind_log",
  "Read the wiki activity log — chronological record of all ingests, queries, lints, and reviews.",
  {
    lines: z
      .number()
      .optional()
      .describe("Number of recent log entries to return (default: all)"),
  },
  async ({ lines }) => {
    const log = await readLog(WIKI_PATH);
    if (!log.trim()) {
      return {
        content: [{ type: "text" as const, text: "Wiki log is empty." }],
      };
    }

    if (lines) {
      const entries = log.split("\n## ").filter(Boolean);
      const recent = entries.slice(-lines);
      return {
        content: [{ type: "text" as const, text: recent.map((e) => `## ${e}`).join("\n") }],
      };
    }

    return { content: [{ type: "text" as const, text: log }] };
  }
);

// Tool: Initialize wiki structure
server.tool(
  "mind_init",
  "Initialize the mind-wiki directory structure. Creates sources/, wiki/, skills/ and all subdirectories. Safe to run multiple times — only creates what's missing.",
  {
    path: z
      .string()
      .optional()
      .describe("Path to initialize the wiki in (defaults to MIND_WIKI_PATH)"),
  },
  async ({ path }) => {
    const targetPath = path || WIKI_PATH;
    const result = await initWiki(targetPath);
    return { content: [{ type: "text" as const, text: result }] };
  }
);

// Tool: List pages by type
server.tool(
  "mind_pages",
  "List all wiki pages, optionally filtered by type (idea, journal, person, strategy, technology, project, resource) or domain.",
  {
    type: z
      .string()
      .optional()
      .describe("Filter by page type (idea, journal, person, strategy, technology, project, resource)"),
    domain: z.string().optional().describe("Filter by domain tag"),
    tag: z.string().optional().describe("Filter by tag"),
  },
  async ({ type, domain, tag }) => {
    let pages = await getAllPages(WIKI_PATH);

    if (type) {
      pages = pages.filter((p) => p.frontmatter.type === type);
    }
    if (domain) {
      pages = pages.filter(
        (p) => Array.isArray(p.frontmatter.domains) && p.frontmatter.domains.includes(domain)
      );
    }
    if (tag) {
      pages = pages.filter(
        (p) => Array.isArray(p.frontmatter.tags) && p.frontmatter.tags.includes(tag)
      );
    }

    if (pages.length === 0) {
      return {
        content: [
          {
            type: "text" as const,
            text: `No pages found${type ? ` of type '${type}'` : ""}${domain ? ` in domain '${domain}'` : ""}${tag ? ` with tag '${tag}'` : ""}.`,
          },
        ],
      };
    }

    let result = `Found ${pages.length} page(s):\n\n`;
    for (const page of pages) {
      const title = page.frontmatter.title || page.relativePath;
      const domains = Array.isArray(page.frontmatter.domains)
        ? page.frontmatter.domains.join(", ")
        : "";
      result += `- **${title}** (${page.frontmatter.type}) — domains: ${domains} — ${page.relativePath}\n`;
    }

    return { content: [{ type: "text" as const, text: result }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
