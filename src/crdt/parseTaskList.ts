export interface ParsedTaskInput {
  title: string;
  completed?: boolean;
  sectionId?: string | null;
  sectionTitle?: string;
}

export interface ParsedPasteResult {
  items: ParsedTaskInput[];
  isBulk: boolean;
  hadBullet: boolean;
}

const ASCII_BULLET_RE = /^[-*+–—](?:\s+|$)/;
const SYMBOL_BULLET_RE = /^[•◦▪▫‣⁃▸▹►→]\s*/;
const NUMBERED_BULLET_RE = /^(?:\(\d+\)|\d+[.)])(?:\s+|$)/;
const CHECKBOX_UNCHECKED_RE = /^(?:\[[ \t]?\](?:\s+|$)|[☐❍❏❑▢□]\s*)/;
const CHECKBOX_CHECKED_RE = /^(?:\[[xX✓✔]\](?:\s+|$)|[☑✅✓✔]\uFE0E?\s*)/;

const MARKDOWN_HEADING_RE = /^#{1,6}\s+(.+?):?$/;
const BOLD_HEADING_RE = /^\*\*(.+?):?\*\*$/;
const INLINE_PREFIX_RE = /^([A-Za-z0-9 &/'-]{1,24}):\s+(.+)$/;
const SCHEME_PREFIXES = new Set(['http', 'https', 'ftp', 'mailto', 'tel', 'wss', 'ws']);

function cleanLine(raw: string): string {
  return raw.replace(/[\u00a0\u200b]/g, ' ').trim();
}

function startsWithListMarker(text: string): boolean {
  return (
    ASCII_BULLET_RE.test(text) ||
    SYMBOL_BULLET_RE.test(text) ||
    NUMBERED_BULLET_RE.test(text) ||
    CHECKBOX_CHECKED_RE.test(text) ||
    CHECKBOX_UNCHECKED_RE.test(text)
  );
}

function parseHeadingLine(rawLine: string): string | null {
  const text = cleanLine(rawLine);
  if (!text) return null;

  const mdMatch = text.match(MARKDOWN_HEADING_RE);
  if (mdMatch) {
    const title = mdMatch[1].trim();
    if (title.length > 0 && title.length <= 40) return title;
    return null;
  }

  const boldMatch = text.match(BOLD_HEADING_RE);
  if (boldMatch) {
    const title = boldMatch[1].trim();
    if (title.length > 0 && title.length <= 40) return title;
    return null;
  }

  if (
    !startsWithListMarker(text) &&
    !text.includes('://') &&
    text.endsWith(':')
  ) {
    const title = text.slice(0, -1).trim();
    if (title.length >= 1 && title.length <= 40 && /[A-Za-z]/.test(title)) {
      return title;
    }
  }

  return null;
}

function parseSingleLine(
  rawLine: string,
): { title: string; completed: boolean; hadBullet: boolean } | null {
  let text = cleanLine(rawLine);
  if (!text) return null;

  let hadBullet = false;
  let completed = false;

  if (ASCII_BULLET_RE.test(text)) {
    text = text.replace(ASCII_BULLET_RE, '');
    hadBullet = true;
  } else if (SYMBOL_BULLET_RE.test(text)) {
    text = text.replace(SYMBOL_BULLET_RE, '');
    hadBullet = true;
  } else if (NUMBERED_BULLET_RE.test(text)) {
    text = text.replace(NUMBERED_BULLET_RE, '');
    hadBullet = true;
  }

  if (CHECKBOX_CHECKED_RE.test(text)) {
    text = text.replace(CHECKBOX_CHECKED_RE, '');
    hadBullet = true;
    completed = true;
  } else if (CHECKBOX_UNCHECKED_RE.test(text)) {
    text = text.replace(CHECKBOX_UNCHECKED_RE, '');
    hadBullet = true;
    completed = false;
  }

  text = text.trim();
  if (!text) return null;

  return { title: text, completed, hadBullet };
}

export function parseInlineSectionPrefix(
  input: string,
): { sectionTitle: string; title: string } | null {
  const trimmed = cleanLine(input);
  if (!trimmed) return null;

  const match = trimmed.match(INLINE_PREFIX_RE);
  if (!match) return null;

  const sectionTitle = match[1].trim();
  const title = match[2].trim();
  if (!sectionTitle || !title) return null;
  if (!/[A-Za-z]/.test(sectionTitle)) return null;
  if (sectionTitle.split(/\s+/).length > 3) return null;
  if (SCHEME_PREFIXES.has(sectionTitle.toLowerCase())) return null;

  return { sectionTitle, title };
}

export function parsePastedTasks(rawText: string): ParsedPasteResult {
  const rawLines = rawText.split(/\r\n|\n|\r/);
  const nonEmpty = rawLines.map(cleanLine).filter((line) => line.length > 0);

  let candidateLines = nonEmpty;
  if (nonEmpty.length === 1 && nonEmpty[0].startsWith('•')) {
    const segments = nonEmpty[0]
      .split('•')
      .map(cleanLine)
      .filter((seg) => seg.length > 0);
    if (segments.length >= 2) {
      candidateLines = segments.map((seg) => `• ${seg}`);
    }
  }

  const parsed: Array<{
    title: string;
    completed: boolean;
    hadBullet: boolean;
    sectionTitle?: string;
  }> = [];

  if (candidateLines.length >= 2) {
    let currentSection: string | undefined;
    for (let i = 0; i < candidateLines.length; i += 1) {
      const line = candidateLines[i];
      const heading = parseHeadingLine(line);
      if (heading !== null) {
        const hasTaskAfter = candidateLines
          .slice(i + 1)
          .some((later) => parseHeadingLine(later) === null && parseSingleLine(later) !== null);
        if (hasTaskAfter) {
          currentSection = heading;
          continue;
        }
      }

      const item = parseSingleLine(line);
      if (item) {
        parsed.push(currentSection ? { ...item, sectionTitle: currentSection } : item);
      }
    }
  } else {
    for (const line of candidateLines) {
      const item = parseSingleLine(line);
      if (item) {
        parsed.push(item);
      }
    }
  }

  if (parsed.length === 0) {
    return { items: [], isBulk: false, hadBullet: false };
  }

  if (parsed.length >= 2) {
    return {
      items: parsed.map(({ title, completed, sectionTitle }) =>
        sectionTitle ? { title, completed, sectionTitle } : { title, completed },
      ),
      isBulk: true,
      hadBullet: parsed.some((p) => p.hadBullet),
    };
  }

  const only = parsed[0];
  return {
    items: [
      only.sectionTitle
        ? { title: only.title, completed: only.completed, sectionTitle: only.sectionTitle }
        : { title: only.title, completed: only.completed },
    ],
    isBulk: false,
    hadBullet: only.hadBullet,
  };
}
