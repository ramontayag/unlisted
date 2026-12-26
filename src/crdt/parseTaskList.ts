export interface ParsedTaskInput {
  title: string;
  completed?: boolean;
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

function cleanLine(raw: string): string {
  return raw.replace(/[\u00a0\u200b]/g, ' ').trim();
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

  const parsed: Array<{ title: string; completed: boolean; hadBullet: boolean }> = [];
  for (const line of candidateLines) {
    const item = parseSingleLine(line);
    if (item) {
      parsed.push(item);
    }
  }

  if (parsed.length === 0) {
    return { items: [], isBulk: false, hadBullet: false };
  }

  if (parsed.length >= 2) {
    return {
      items: parsed.map(({ title, completed }) => ({ title, completed })),
      isBulk: true,
      hadBullet: parsed.some((p) => p.hadBullet),
    };
  }

  return {
    items: [{ title: parsed[0].title, completed: parsed[0].completed }],
    isBulk: false,
    hadBullet: parsed[0].hadBullet,
  };
}
