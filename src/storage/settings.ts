import { deriveHandleFromId, generateRandomHandle } from './handles';

const DEVICE_ID_KEY = 'unlisted:deviceId';
const RELAY_URLS_KEY = 'unlisted:relayUrls';
const DISPLAY_NAME_KEY = 'unlisted:displayName';
const NOTIFICATIONS_ENABLED_KEY = 'unlisted:notificationsEnabled';
const SHAKE_TO_UNDO_ENABLED_KEY = 'unlisted:shakeToUndoEnabled';

export const DEFAULT_PUBLIC_RELAYS: readonly string[] = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
];

export const SUGGESTED_PUBLIC_RELAYS: readonly string[] = DEFAULT_PUBLIC_RELAYS;

function createRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = createRandomId();
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return createRandomId();
  }
}

export function validateRelayUrl(
  input: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter a relay URL starting with wss://' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid wss:// relay URL' };
  }
  if (parsed.protocol !== 'wss:') {
    return { ok: false, error: 'Only encrypted wss:// relays are allowed' };
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'Relay URL is missing a hostname' };
  }
  // Remove trailing slash for root URLs so deduplication is predictable
  const normalized =
    parsed.pathname === '/' && !parsed.search && !parsed.hash
      ? `${parsed.protocol}//${parsed.host}`
      : parsed.toString();
  return { ok: true, url: normalized };
}

export function loadRelayUrls(): string[] {
  try {
    const raw = localStorage.getItem(RELAY_URLS_KEY);
    if (raw === null) return [...DEFAULT_PUBLIC_RELAYS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PUBLIC_RELAYS];
    const result: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const validated = validateRelayUrl(item);
      if (validated.ok && !seen.has(validated.url)) {
        seen.add(validated.url);
        result.push(validated.url);
      }
    }
    return result;
  } catch {
    return [...DEFAULT_PUBLIC_RELAYS];
  }
}

export function saveRelayUrls(urls: string[]): void {
  try {
    localStorage.setItem(RELAY_URLS_KEY, JSON.stringify(urls));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadDisplayName(): string {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  try {
    const trimmed = name.trim();
    if (trimmed) {
      localStorage.setItem(DISPLAY_NAME_KEY, trimmed);
    } else {
      localStorage.removeItem(DISPLAY_NAME_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getOrCreateDisplayName(deviceId?: string): string {
  const existing = loadDisplayName();
  if (existing) {
    return existing;
  }
  const generated = deriveHandleFromId(deviceId ?? getOrCreateDeviceId());
  saveDisplayName(generated);
  return generated;
}

export function rollDisplayName(currentName?: string): string {
  const next = generateRandomHandle(currentName?.trim() || undefined);
  saveDisplayName(next);
  return next;
}

export function loadNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(NOTIFICATIONS_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIFICATIONS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function loadShakeToUndoEnabled(defaultValue: boolean): boolean {
  try {
    const raw = localStorage.getItem(SHAKE_TO_UNDO_ENABLED_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

export function saveShakeToUndoEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SHAKE_TO_UNDO_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}
