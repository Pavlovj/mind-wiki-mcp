import { readFile, writeFile, readdir, mkdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";

export interface WikiConfig {
  wikiPath: string;
}

export interface PageFrontmatter {
  title?: string;
  type?: string;
  domains?: string[];
  tags?: string[];
  sources?: string[];
  related?: string[];
  confidence?: string;
  needs_review?: boolean;
  created?: string;
  updated?: string;
  [key: string]: unknown;
}

export interface WikiPage {
  path: string;
  relativePath: string;
  frontmatter: PageFrontmatter;
  content: string;
  body: string;
}

function parseFrontmatter(content: string): { frontmatter: PageFrontmatter; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) return { frontmatter: {}, body: content };

  const fm: PageFrontmatter = {};
  const lines = match[1].split("\n");
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    let value: unknown = line.slice(colonIdx + 1).trim();

    if (typeof value === "string" && value.startsWith("[") && value.endsWith("]")) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (value === "true") {
      value = true;
    } else if (value === "false") {
      value = false;
    }

    fm[key] = value;
  }

  return { frontmatter: fm, body: match[2] };
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function findMarkdownFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  if (!(await exists(dir))) return files;

  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findMarkdownFiles(fullPath)));
    } else if (entry.name.endsWith(".md")) {
      files.push(fullPath);
    }
  }
  return files;
}

export async function readWikiPage(
  wikiPath: string,
  filePath: string
): Promise<WikiPage> {
  const content = await readFile(filePath, "utf-8");
  const { frontmatter, body } = parseFrontmatter(content);
  return {
    path: filePath,
    relativePath: relative(wikiPath, filePath),
    frontmatter,
    content,
    body,
  };
}

export async function getAllPages(wikiPath: string): Promise<WikiPage[]> {
  const pagesDir = join(wikiPath, "wiki", "pages");
  const files = await findMarkdownFiles(pagesDir);
  const pages: WikiPage[] = [];
  for (const file of files) {
    pages.push(await readWikiPage(wikiPath, file));
  }
  return pages;
}

export async function readIndex(wikiPath: string): Promise<string> {
  const indexPath = join(wikiPath, "wiki", "index.md");
  if (!(await exists(indexPath))) return "";
  return readFile(indexPath, "utf-8");
}

export async function readLog(wikiPath: string): Promise<string> {
  const logPath = join(wikiPath, "wiki", "log.md");
  if (!(await exists(logPath))) return "";
  return readFile(logPath, "utf-8");
}

export async function appendToLog(
  wikiPath: string,
  entry: string
): Promise<void> {
  const logPath = join(wikiPath, "wiki", "log.md");
  const existing = await readFile(logPath, "utf-8");
  await writeFile(logPath, existing + "\n" + entry + "\n", "utf-8");
}

export async function getStats(wikiPath: string): Promise<string> {
  const pages = await getAllPages(wikiPath);
  const sourcesDir = join(wikiPath, "sources");
  const sourceFiles = await findMarkdownFiles(sourcesDir);

  const typeCounts: Record<string, number> = {
    idea: 0,
    journal: 0,
    person: 0,
    strategy: 0,
    technology: 0,
    project: 0,
    resource: 0,
  };

  const domainCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  let needsReview = 0;
  let lowConfidence = 0;
  let noSources = 0;

  for (const page of pages) {
    const type = (page.frontmatter.type as string) || "unknown";
    typeCounts[type] = (typeCounts[type] || 0) + 1;

    const domains = page.frontmatter.domains;
    if (Array.isArray(domains)) {
      for (const d of domains) {
        domainCounts[d] = (domainCounts[d] || 0) + 1;
      }
    }

    const tags = page.frontmatter.tags;
    if (Array.isArray(tags)) {
      for (const t of tags) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
    }

    if (page.frontmatter.needs_review === true) needsReview++;
    if (page.frontmatter.confidence === "low") lowConfidence++;
    const sources = page.frontmatter.sources;
    if (!sources || (Array.isArray(sources) && sources.length === 0)) noSources++;
  }

  const topTags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, count]) => `${tag} (${count})`)
    .join(", ");

  const domainList = Object.entries(domainCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([domain, count]) => `${domain} (${count})`)
    .join(", ");

  // Count orphan pages (pages not referenced by any other page)
  const allBodies = pages.map((p) => p.body).join("\n");
  let orphanCount = 0;
  for (const page of pages) {
    const filename = page.relativePath.split("/").pop()?.replace(".md", "") || "";
    if (!allBodies.includes(`[[${filename}]]`)) orphanCount++;
  }

  const log = await readLog(wikiPath);
  const logLines = log.split("\n").filter((l) => l.startsWith("## ["));
  const lastActivity = logLines.length > 0 ? logLines[logLines.length - 1] : "No activity yet";

  return `Mind Wiki Stats
─────────────────────────
Pages:        ${pages.length} total
  Ideas:      ${typeCounts.idea}  |  Journal:    ${typeCounts.journal}
  People:     ${typeCounts.person}  |  Strategies: ${typeCounts.strategy}
  Technology: ${typeCounts.technology}  |  Projects:   ${typeCounts.project}
  Resources:  ${typeCounts.resource}

Sources:      ${sourceFiles.length} raw sources ingested

Domains:      ${domainList || "none yet"}
Top tags:     ${topTags || "none yet"}

Health:
  Needs review:    ${needsReview} pages
  Low confidence:  ${lowConfidence} pages
  No sources:      ${noSources} pages
  Orphan pages:    ${orphanCount} pages

Last activity: ${lastActivity}
─────────────────────────`;
}

export async function queryWiki(
  wikiPath: string,
  query: string
): Promise<string> {
  const index = await readIndex(wikiPath);
  if (!index.trim()) return "Wiki is empty. Run an ingest first to initialize.";

  const queryLower = query.toLowerCase();
  const pages = await getAllPages(wikiPath);

  // Score pages by relevance
  const scored = pages.map((page) => {
    let score = 0;
    const titleLower = ((page.frontmatter.title as string) || "").toLowerCase();
    const bodyLower = page.body.toLowerCase();

    // Title match
    if (titleLower.includes(queryLower)) score += 10;

    // Domain/tag match
    const domains = page.frontmatter.domains;
    if (Array.isArray(domains)) {
      for (const d of domains) {
        if (queryLower.includes(d.toLowerCase())) score += 5;
      }
    }
    const tags = page.frontmatter.tags;
    if (Array.isArray(tags)) {
      for (const t of tags) {
        if (queryLower.includes(t.toLowerCase())) score += 5;
      }
    }

    // Body keyword match
    const words = queryLower.split(/\s+/);
    for (const word of words) {
      if (word.length < 3) continue;
      const regex = new RegExp(word, "gi");
      const matches = bodyLower.match(regex);
      if (matches) score += matches.length;
    }

    return { page, score };
  });

  const relevant = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  if (relevant.length === 0) {
    return `No wiki pages found matching "${query}". The wiki may not have content about this topic yet. Consider ingesting relevant sources.`;
  }

  let result = `## Query: "${query}"\n\nFound ${relevant.length} relevant page(s):\n\n`;

  for (const { page, score } of relevant) {
    const title = page.frontmatter.title || page.relativePath;
    const type = page.frontmatter.type || "unknown";
    const domains = Array.isArray(page.frontmatter.domains)
      ? page.frontmatter.domains.join(", ")
      : "";

    // Extract summary (first section content)
    const summaryMatch = page.body.match(/## (?:Summary|Overview|Entry|What It Is|Who|Goal)\n\n([\s\S]*?)(?=\n## |\n$)/);
    const summary = summaryMatch ? summaryMatch[1].trim().slice(0, 300) : page.body.slice(0, 300);

    result += `### ${title}\n`;
    result += `- **Type:** ${type} | **Domains:** ${domains} | **Relevance:** ${score}\n`;
    result += `- **Path:** ${page.relativePath}\n`;
    result += `${summary}\n\n`;
  }

  return result;
}

export async function lintWiki(wikiPath: string): Promise<string> {
  const pages = await getAllPages(wikiPath);
  const index = await readIndex(wikiPath);
  const issues: string[] = [];
  const autoFixed: string[] = [];

  // Check index consistency
  for (const page of pages) {
    const filename = page.relativePath;
    if (!index.includes(filename)) {
      issues.push(`[INDEX] Page not in index: ${filename}`);
    }
  }

  // Check frontmatter completeness
  const requiredFields = ["title", "type", "domains", "sources", "created", "updated"];
  for (const page of pages) {
    for (const field of requiredFields) {
      if (!(field in page.frontmatter) || page.frontmatter[field] === undefined) {
        issues.push(`[FRONTMATTER] Missing '${field}' in ${page.relativePath}`);
      }
    }
  }

  // Check for needs_review
  const reviewCount = pages.filter((p) => p.frontmatter.needs_review === true).length;
  if (reviewCount > 0) {
    issues.push(`[REVIEW] ${reviewCount} page(s) with needs_review: true`);
  }

  // Check for low confidence
  const lowConf = pages.filter((p) => p.frontmatter.confidence === "low");
  if (lowConf.length > 0) {
    issues.push(
      `[CONFIDENCE] ${lowConf.length} page(s) with low confidence: ${lowConf.map((p) => p.relativePath).join(", ")}`
    );
  }

  // Check for empty sources
  const noSources = pages.filter(
    (p) => !p.frontmatter.sources || (Array.isArray(p.frontmatter.sources) && p.frontmatter.sources.length === 0)
  );
  if (noSources.length > 0) {
    issues.push(`[SOURCES] ${noSources.length} page(s) with no sources cited`);
  }

  // Check for orphan pages
  const allBodies = pages.map((p) => p.body).join("\n") + "\n" + index;
  const orphans = pages.filter((p) => {
    const filename = p.relativePath.split("/").pop()?.replace(".md", "") || "";
    return !allBodies.includes(`[[${filename}]]`) && !index.includes(filename);
  });
  if (orphans.length > 0) {
    issues.push(
      `[ORPHAN] ${orphans.length} orphan page(s): ${orphans.map((p) => p.relativePath).join(", ")}`
    );
  }

  // Check for broken wikilinks
  const wikilinkRegex = /\[\[([^\]]+)\]\]/g;
  const allFilenames = pages.map((p) => {
    const parts = p.relativePath.split("/");
    return parts[parts.length - 1].replace(".md", "");
  });

  for (const page of pages) {
    let match;
    while ((match = wikilinkRegex.exec(page.body)) !== null) {
      const target = match[1];
      if (!allFilenames.includes(target)) {
        issues.push(`[BROKEN LINK] [[${target}]] in ${page.relativePath} — page not found`);
      }
    }
  }

  // Check tag consistency
  const allTags = new Map<string, string[]>();
  for (const page of pages) {
    const tags = page.frontmatter.tags;
    if (Array.isArray(tags)) {
      for (const tag of tags) {
        const lower = tag.toLowerCase();
        if (!allTags.has(lower)) allTags.set(lower, []);
        allTags.get(lower)!.push(tag);
      }
    }
  }
  for (const [, variants] of allTags) {
    const unique = [...new Set(variants)];
    if (unique.length > 1) {
      issues.push(`[TAGS] Inconsistent tag variants: ${unique.join(", ")}`);
    }
  }

  const today = new Date().toISOString().split("T")[0];

  if (issues.length === 0) {
    return `Lint complete (${today}): No issues found. Wiki is healthy!`;
  }

  let report = `## Lint Report (${today})\n\n`;
  report += `**${issues.length} issue(s) found, ${autoFixed.length} auto-fixed**\n\n`;
  for (const issue of issues) {
    report += `- ${issue}\n`;
  }

  return report;
}

export async function getReviewQueue(wikiPath: string): Promise<string> {
  const pages = await getAllPages(wikiPath);
  const reviewable = pages.filter((p) => p.frontmatter.needs_review === true);

  if (reviewable.length === 0) {
    return "No pages need review. All clear!";
  }

  // Sort: low confidence first, then medium, then by date (newest first)
  reviewable.sort((a, b) => {
    const confOrder: Record<string, number> = { low: 0, medium: 1, high: 2 };
    const aConf = confOrder[(a.frontmatter.confidence as string) || "medium"] ?? 1;
    const bConf = confOrder[(b.frontmatter.confidence as string) || "medium"] ?? 1;
    if (aConf !== bConf) return aConf - bConf;

    const aDate = (a.frontmatter.created as string) || "";
    const bDate = (b.frontmatter.created as string) || "";
    return bDate.localeCompare(aDate);
  });

  let result = `## Review Queue\n\n**${reviewable.length} page(s) need review:**\n\n`;

  for (let i = 0; i < reviewable.length; i++) {
    const page = reviewable[i];
    const title = page.frontmatter.title || page.relativePath;
    const type = page.frontmatter.type || "unknown";
    const confidence = page.frontmatter.confidence || "medium";
    const domains = Array.isArray(page.frontmatter.domains)
      ? page.frontmatter.domains.join(", ")
      : "";
    const sources = Array.isArray(page.frontmatter.sources)
      ? page.frontmatter.sources.join(", ")
      : "";

    const summaryMatch = page.body.match(
      /## (?:Summary|Overview|Entry|What It Is|Who|Goal)\n\n([\s\S]*?)(?=\n## |\n$)/
    );
    const summary = summaryMatch ? summaryMatch[1].trim().slice(0, 200) : "";

    result += `### ${i + 1}. ${title}\n`;
    result += `- **Type:** ${type} | **Confidence:** ${confidence} | **Domains:** ${domains}\n`;
    result += `- **Sources:** ${sources || "none"}\n`;
    result += `- **Path:** ${page.relativePath}\n`;
    if (summary) result += `- **Preview:** ${summary}\n`;
    result += `\n`;
  }

  return result;
}

export async function initWiki(wikiPath: string): Promise<string> {
  const dirs = [
    "sources",
    "wiki",
    "wiki/pages",
    "wiki/pages/ideas",
    "wiki/pages/journal",
    "wiki/pages/people",
    "wiki/pages/strategies",
    "wiki/pages/technology",
    "wiki/pages/projects",
    "wiki/pages/resources",
    "skills",
  ];

  const created: string[] = [];

  for (const dir of dirs) {
    const fullPath = join(wikiPath, dir);
    if (!(await exists(fullPath))) {
      await mkdir(fullPath, { recursive: true });
      created.push(dir);
    }
  }

  const indexPath = join(wikiPath, "wiki", "index.md");
  if (!(await exists(indexPath))) {
    await writeFile(
      indexPath,
      `# Wiki Index

> L1 layer — read this FIRST before diving into any full page.
> One line per entry. Organized by entity type.

## Ideas

## Journal

## People

## Strategies

## Technology

## Projects

## Resources
`,
      "utf-8"
    );
    created.push("wiki/index.md");
  }

  const logPath = join(wikiPath, "wiki", "log.md");
  if (!(await exists(logPath))) {
    const today = new Date().toISOString().split("T")[0];
    await writeFile(
      logPath,
      `# Wiki Log

> Chronological, append-only record of all wiki activity.
> Prefixes: ingest, create, update, query, lint, review

## [${today}] create | Wiki Initialized
Wiki structure created by mind-wiki-mcp.
`,
      "utf-8"
    );
    created.push("wiki/log.md");
  }

  if (created.length === 0) {
    return "Wiki already initialized. No changes needed.";
  }

  return `Wiki initialized! Created:\n${created.map((c) => `  - ${c}`).join("\n")}`;
}
