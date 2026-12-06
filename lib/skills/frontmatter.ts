import { createHash } from 'node:crypto';
import YAML from 'yaml';

export const FLOW_TASTE_MAX_BYTES = 100 * 1024; // 100 KB
export const FLOW_TASTE_NAME = 'flow-taste';
export const NFA_FLOWS_NAME = 'nfa-flows';

export const DEFAULT_FLOW_TASTE = `---
name: flow-taste
description: My personal taste for how I design AI workflows in nfa — which tools and accounts I prefer for which work, how I like cards worded, and habits I've picked up. Load alongside nfa-flows whenever creating or updating flows, and suggest additions when you notice new preferences.
---

# My flow taste

This file is mine and grows over time. Default rules below — add my preferences as you learn them.

## Tool & account habits
- Prefer claude-code for codebase changes and claude-chat or brain for thinking and specs.
- Use hand for small manual steps (sending prompts, downloading, moving files) so they don't hide inside an agent card.
- Check list_accounts before assigning accounts; never invent an account name.

## Branching & structure
- Run independent research, design, or generation tracks in parallel branches.
- Put an output card at the end of every branch that feeds into a merge.
- Keep one focused responsibility per card; put sequential micro-steps inside a card's steps list rather than splitting into many cards.

## Wording
- Keep card titles short, concrete, and scannable at a glance (under ~60 characters).
- Name outputs by exact file or artifact name (for example spec.md, hero.png, build-report.md).
`;

export interface ParsedFrontmatter {
  name: string;
  description: string;
  frontmatterRaw: string;
  body: string;
  byteLength: number;
  sha256: string;
}

export type ValidationResult =
  | { ok: true; parsed: ParsedFrontmatter }
  | { ok: false; error: string };

export interface TasteSectionEdit {
  section: string;
  mode: 'append' | 'replace' | 'add';
  content: string;
}

export interface SkillManifestFile {
  path: string;
  uri: string;
  mimeType: string;
  size: number;
  sha256: string;
}

export interface SkillManifest {
  name: string;
  description: string;
  frontmatter: string;
  uri: string;
  files: SkillManifestFile[];
  cache: {
    visibility: 'private';
    maxAge: number;
  };
}

export function sha256Hex(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function utf8ByteLength(content: string): number {
  return Buffer.byteLength(content, 'utf8');
}

/**
 * Extracts raw YAML frontmatter (verbatim between opening and closing ---) and body.
 */
export function extractFrontmatter(raw: string): {
  frontmatterRaw: string;
  yamlContent: string;
  body: string;
} | null {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return null;
  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx === -1) return null;

  const afterClosing = normalized.slice(endIdx + 4);
  if (afterClosing.length > 0 && !afterClosing.startsWith('\n')) {
    return null;
  }

  const yamlContent = normalized.slice(4, endIdx);
  const frontmatterRaw = normalized.slice(0, endIdx + 4);
  const body = afterClosing.startsWith('\n') ? afterClosing.slice(1) : afterClosing;
  return { frontmatterRaw, yamlContent, body };
}

/**
 * Validates any skill markdown document strictly.
 * For `flow-taste`, enforces `name: flow-taste`, description 1–1,024 chars,
 * valid YAML frontmatter, and max UTF-8 size of 100 KB.
 */
export function validateSkillMarkdown(
  raw: string,
  expectedName: string = FLOW_TASTE_NAME
): ValidationResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, error: 'The file is empty.' };
  }

  const byteLength = utf8ByteLength(raw);
  if (byteLength > FLOW_TASTE_MAX_BYTES) {
    return {
      ok: false,
      error: `The file is too large (${Math.ceil(byteLength / 1024)} KB). Maximum size is 100 KB.`,
    };
  }

  const extracted = extractFrontmatter(raw);
  if (!extracted) {
    return {
      ok: false,
      error:
        'Missing YAML frontmatter. The file must start with --- on line 1 and close the frontmatter block with ---.',
    };
  }

  let parsedYaml: unknown;
  try {
    parsedYaml = YAML.parse(extracted.yamlContent);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'invalid YAML';
    return {
      ok: false,
      error: `Invalid YAML frontmatter: ${msg}`,
    };
  }

  if (!parsedYaml || typeof parsedYaml !== 'object' || Array.isArray(parsedYaml)) {
    return {
      ok: false,
      error: 'Frontmatter must be a YAML mapping with name and description fields.',
    };
  }

  const record = parsedYaml as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (name !== expectedName) {
    return {
      ok: false,
      error: `The frontmatter name must stay "${expectedName}" (found "${name || 'missing'}").`,
    };
  }

  const description =
    typeof record.description === 'string' ? record.description.trim() : '';
  if (description.length < 1 || description.length > 1024) {
    return {
      ok: false,
      error:
        'Frontmatter description must be between 1 and 1,024 characters long.',
    };
  }

  return {
    ok: true,
    parsed: {
      name,
      description,
      frontmatterRaw: extracted.frontmatterRaw,
      body: extracted.body,
      byteLength,
      sha256: sha256Hex(raw),
    },
  };
}

/**
 * Applies targeted section edits to a markdown taste document while preserving
 * the exact YAML frontmatter untouched (so `name: flow-taste` can never drift).
 */
export function applyTasteSectionEdits(
  currentMarkdown: string,
  edits: readonly TasteSectionEdit[]
): { ok: true; nextMarkdown: string } | { ok: false; error: string } {
  const extracted = extractFrontmatter(currentMarkdown);
  if (!extracted) {
    return { ok: false, error: 'Current flow-taste document is missing valid frontmatter.' };
  }

  let body = extracted.body;

  for (const edit of edits) {
    const heading = edit.section.trim();
    const content = edit.content.trim();
    if (!heading) {
      return { ok: false, error: 'Each edit must specify a non-empty section name.' };
    }
    if (!content) {
      return { ok: false, error: `Edit for section "${heading}" has empty content.` };
    }

    const lines = body.split('\n');
    const headingRegex = new RegExp(
      `^##\\s+${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`,
      'i'
    );
    const startIdx = lines.findIndex((line) => headingRegex.test(line.trim()));

    if (edit.mode === 'add') {
      if (startIdx !== -1) {
        return {
          ok: false,
          error: `Section "## ${heading}" already exists. Use mode "append" or "replace" instead.`,
        };
      }
      const trimmedBody = body.trimEnd();
      body = `${trimmedBody}\n\n## ${heading}\n${content}\n`;
      continue;
    }

    if (startIdx === -1) {
      if (edit.mode === 'append') {
        const trimmedBody = body.trimEnd();
        body = `${trimmedBody}\n\n## ${heading}\n${content}\n`;
        continue;
      }
      return {
        ok: false,
        error: `Section "## ${heading}" not found. Use mode "add" to create a new section.`,
      };
    }

    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i += 1) {
      if (/^##\s+/.test(lines[i].trim())) {
        endIdx = i;
        break;
      }
    }

    if (edit.mode === 'replace') {
      const replacement = [lines[startIdx], content, ''];
      lines.splice(startIdx, endIdx - startIdx, ...replacement);
      body = lines.join('\n');
    } else {
      // append before next section
      let insertAt = endIdx;
      while (insertAt > startIdx + 1 && lines[insertAt - 1].trim() === '') {
        insertAt -= 1;
      }
      lines.splice(insertAt, 0, content);
      body = lines.join('\n');
    }
  }

  const nextMarkdown = `${extracted.frontmatterRaw}\n${body.replace(/^\n*/, '\n')}`;
  const validation = validateSkillMarkdown(nextMarkdown, FLOW_TASTE_NAME);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }
  return { ok: true, nextMarkdown };
}

/**
 * Builds an MCP Skills Extension manifest directly from the exact bytes served.
 * Never returns "dynamic"; digest, byte length, and verbatim frontmatter always match served bytes.
 */
export function buildSkillManifest(
  rawContent: string,
  expectedName: string
): SkillManifest {
  const result = validateSkillMarkdown(rawContent, expectedName);
  if (!result.ok) {
    throw new Error(`Invalid skill "${expectedName}": ${result.error}`);
  }
  const { parsed } = result;
  const uri = `skill://${parsed.name}/SKILL.md`;
  return {
    name: parsed.name,
    description: parsed.description,
    frontmatter: parsed.frontmatterRaw,
    uri,
    files: [
      {
        path: 'SKILL.md',
        uri,
        mimeType: 'text/markdown',
        size: parsed.byteLength,
        sha256: `sha256:${parsed.sha256}`,
      },
    ],
    cache: {
      visibility: 'private',
      maxAge: 30,
    },
  };
}
