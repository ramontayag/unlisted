// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { deleteListEntry, getAllLists, getRemovedLists } from '../../storage/listIndex';
import { DEFAULT_PUBLIC_RELAYS } from '../../storage/settings';

vi.mock('nostr-tools/relay', () => ({
  Relay: class FakeRelay {
    readonly url: string;
    connected = false;
    onclose: (() => void) | null = null;
    constructor(url: string) {
      this.url = url;
    }
    async connect() {
      this.connected = true;
    }
    subscribe() {
      return { close() {} };
    }
    async publish() {
      return 'ok';
    }
    close() {
      this.connected = false;
    }
  },
}));

describe('Unlisted App UI', () => {
  const persistSpy = vi.fn(async () => true);

  beforeEach(async () => {
    cleanup();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    delete window.NDEFReader;
    persistSpy.mockClear();

    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: persistSpy },
    });

    const existing = await getAllLists();
    for (const entry of existing) {
      await deleteListEntry(entry.id);
    }
    const removed = await getRemovedLists();
    for (const entry of removed) {
      await deleteListEntry(entry.id);
    }
  });

  afterEach(() => {
    cleanup();
    delete window.NDEFReader;
  });

  it('calls navigator.storage.persist(), generates #secret without reload, and saves to IndexedDB', async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect(persistSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    });
    await waitFor(async () => {
      const lists = await getAllLists();
      expect(lists).toHaveLength(1);
      expect(`#${lists[0].secret}`).toBe(window.location.hash);
    });

    // Never expose Nostr keys anywhere in UI
    expect(container.textContent).not.toMatch(/nsec1|npub1/i);
  });

  it('supports adding, toggling, inline-renaming, and deleting tasks', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const input = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(input, { target: { value: 'Oat milk' } });
    fireEvent.submit(input.closest('form')!);

    expect(await screen.findByText('Oat milk')).toBeTruthy();

    // Inline rename
    fireEvent.click(screen.getByText('Oat milk'));
    const editInput = (await screen.findByLabelText('Edit "Oat milk"')) as HTMLInputElement;
    expect(document.activeElement).toBe(editInput);
    expect(editInput.selectionStart).toBe('Oat milk'.length);
    expect(editInput.selectionEnd).toBe('Oat milk'.length);
    expect(screen.getByText(/^Added by .+ \(you\)$/)).toBeTruthy();
    fireEvent.change(editInput, { target: { value: 'Barista oat milk' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(await screen.findByText('Barista oat milk')).toBeTruthy();

    // Toggle complete
    fireEvent.click(screen.getByLabelText('Complete "Barista oat milk"'));
    expect(await screen.findByText('Completed (1)')).toBeTruthy();

    // Delete is hidden from default row to prevent accidental taps
    expect(screen.queryByLabelText('Delete "Barista oat milk"')).toBeNull();

    // Tap item to open inline edit, then delete -> shows Undo toast
    fireEvent.click(screen.getByText('Barista oat milk'));
    fireEvent.click(await screen.findByLabelText('Delete "Barista oat milk"'));
    expect(await screen.findByText('Empty list')).toBeTruthy();
    expect(await screen.findByText('Deleted "Barista oat milk"')).toBeTruthy();
  });

  it('creates a second list and switches back offline while preserving tasks', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });
    const firstHash = window.location.hash;

    // Name list 1 & add task
    const titleInput = screen.getByLabelText('List title');
    fireEvent.focus(titleInput);
    fireEvent.change(titleInput, { target: { value: 'Groceries' } });
    fireEvent.blur(titleInput);

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(composer, { target: { value: 'Sourdough' } });
    fireEvent.submit(composer.closest('form')!);
    expect(await screen.findByText('Sourdough')).toBeTruthy();

    // Open Lists drawer and create list 2
    fireEvent.click(screen.getByLabelText('Open lists'));
    fireEvent.click(await screen.findByText('+ New list'));

    await waitFor(() => {
      expect(window.location.hash).not.toBe(firstHash);
      expect(screen.getByText('Empty list')).toBeTruthy();
    });

    // Switch back to Groceries
    fireEvent.click(screen.getByLabelText('Open lists'));
    fireEvent.click(await screen.findByText('Groceries'));

    await waitFor(() => {
      expect(window.location.hash).toBe(firstHash);
    });
    expect(await screen.findByText('Sourdough')).toBeTruthy();
  });

  it('loads default relays and validates, adds, edits, and removes wss:// relays in the relay settings drawer', async () => {
    render(<App />);
    await waitFor(() => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    });

    fireEvent.click(screen.getByRole('button', { name: /Sync status:/i }));
    const relaysToggle = await screen.findByRole('button', { name: /Sync relays/i });
    expect(relaysToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Relay WebSocket URL')).toBeNull();
    fireEvent.click(relaysToggle);
    const relayInput = await screen.findByLabelText('Relay WebSocket URL');

    for (const url of DEFAULT_PUBLIC_RELAYS) {
      expect(screen.getByText(url)).toBeTruthy();
    }

    // Reject insecure ws://
    fireEvent.change(relayInput, { target: { value: 'ws://insecure.local' } });
    fireEvent.submit(relayInput.closest('form')!);
    expect(await screen.findByText('Only encrypted wss:// relays are allowed')).toBeTruthy();

    // Accept wss://
    fireEvent.change(relayInput, { target: { value: 'wss://vpn.home.ts.net/' } });
    fireEvent.submit(relayInput.closest('form')!);
    expect(await screen.findByText('wss://vpn.home.ts.net')).toBeTruthy();

    // Edit wss:// inline
    fireEvent.click(screen.getByLabelText('Edit relay wss://vpn.home.ts.net'));
    const editRelayInput = await screen.findByLabelText('Edit relay URL');
    fireEvent.change(editRelayInput, { target: { value: 'wss://relay.home.ts.net/' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('wss://relay.home.ts.net')).toBeTruthy();
    expect(screen.queryByText('wss://vpn.home.ts.net')).toBeNull();

    // Remove wss:// requires confirmation; Cancel keeps it
    fireEvent.click(screen.getByLabelText('Remove relay wss://relay.home.ts.net'));
    expect(screen.getByText('Remove this relay?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('wss://relay.home.ts.net')).toBeTruthy();

    // Confirm removal shows Undo and restores exact URL
    fireEvent.click(screen.getByLabelText('Remove relay wss://relay.home.ts.net'));
    fireEvent.click(
      screen.getByLabelText('Confirm remove relay wss://relay.home.ts.net'),
    );
    await waitFor(() => {
      expect(screen.queryByText('wss://relay.home.ts.net')).toBeNull();
    });
    expect(await screen.findByText('Removed relay.home.ts.net')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('wss://relay.home.ts.net')).toBeTruthy();

    // Remove again and confirm
    fireEvent.click(screen.getByLabelText('Remove relay wss://relay.home.ts.net'));
    fireEvent.click(
      screen.getByLabelText('Confirm remove relay wss://relay.home.ts.net'),
    );
    await waitFor(() => {
      expect(screen.queryByText('wss://relay.home.ts.net')).toBeNull();
    });

    // Removing all default relays persists opt-out and reveals suggestion chips
    for (const url of DEFAULT_PUBLIC_RELAYS) {
      fireEvent.click(screen.getByLabelText(`Remove relay ${url}`));
      fireEvent.click(screen.getByLabelText(`Confirm remove relay ${url}`));
    }
    await waitFor(() => {
      expect(screen.queryByText(DEFAULT_PUBLIC_RELAYS[0])).toBeNull();
      expect(
        screen.getByRole('button', {
          name: `+ ${DEFAULT_PUBLIC_RELAYS[0].replace('wss://', '')}`,
        }),
      ).toBeTruthy();
    });
    expect(localStorage.getItem('unlisted:relayUrls')).toBe('[]');
  });

  it('renders offline QR + Copy Link in Share drawer and shows NFC button only when supported', async () => {
    const { container, unmount } = render(<App />);
    await waitFor(() => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    });

    // Without NDEFReader
    fireEvent.click(screen.getByLabelText('Share list'));
    expect(await screen.findByText('Copy Link')).toBeTruthy();
    await waitFor(() => {
      const qr = screen.getByLabelText('Offline QR code for this list');
      expect(qr.querySelector('svg')).not.toBeNull();
    });
    expect(screen.queryByText('Write to NFC sticker')).toBeNull();
    expect(container.textContent).not.toMatch(/nsec1|npub1/i);
    unmount();

    // With NDEFReader present
    const writeSpy = vi.fn(async () => {});
    window.NDEFReader = class {
      write = writeSpy;
      scan = vi.fn(async () => {});
    };

    render(<App />);
    await waitFor(() => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    });
    fireEvent.click(screen.getByLabelText('Share list'));
    const nfcBtn = await screen.findByText('Write to NFC sticker');
    fireEvent.click(nfcBtn);

    await waitFor(() => {
      expect(writeSpy).toHaveBeenCalledWith({
        records: [
          {
            recordType: 'url',
            data: window.location.href,
          },
        ],
      });
    });
    expect(await screen.findByText(/Sticker written/)).toBeTruthy();
  });

  it('adds, displays count badge, and deletes comments on a task', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const input = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(input, { target: { value: 'Coffee beans' } });
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Coffee beans')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Comment on "Coffee beans"'));
    const authorInput = (await screen.findByLabelText('Your name')) as HTMLInputElement;
    const initialHandle = authorInput.value;
    expect(initialHandle).toMatch(/^[a-z]+-[a-z]+$/);
    expect(
      screen.getByText(new RegExp(`^Added by ${initialHandle} \\(you\\) · `)),
    ).toBeTruthy();

    const commentInput = screen.getByPlaceholderText('Add a comment…');
    fireEvent.change(commentInput, { target: { value: 'Whole bean light roast' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Whole bean light roast')).toBeTruthy();
    expect(screen.getByText(initialHandle)).toBeTruthy();
    expect(screen.getByText('you')).toBeTruthy();
    expect(screen.getByLabelText('Comments on "Coffee beans" (1)')).toBeTruthy();

    // Re-roll handle and verify existing comment updates
    fireEvent.click(screen.getByLabelText('New random name'));
    const rolledHandle = authorInput.value;
    expect(rolledHandle).toMatch(/^[a-z]+-[a-z]+$/);
    expect(rolledHandle).not.toBe(initialHandle);
    expect(await screen.findByText(rolledHandle)).toBeTruthy();

    // Edit handle to custom name, commit on blur, and verify both comments show it
    fireEvent.change(authorInput, { target: { value: 'Maya' } });
    fireEvent.blur(authorInput);
    expect(await screen.findByText('Maya')).toBeTruthy();

    fireEvent.change(commentInput, { target: { value: 'Grind coarse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Grind coarse')).toBeTruthy();
    expect(screen.getAllByText('Maya')).toHaveLength(2);

    // First tap asks for confirmation; Cancel keeps the comment
    fireEvent.click(screen.getByLabelText('Delete comment "Whole bean light roast"'));
    expect(screen.getByText('Delete this comment?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Whole bean light roast')).toBeTruthy();

    // Confirm delete shows Undo and restores exact comment
    fireEvent.click(screen.getByLabelText('Delete comment "Whole bean light roast"'));
    fireEvent.click(
      screen.getByLabelText('Confirm delete comment "Whole bean light roast"'),
    );
    expect(await screen.findByText('Deleted comment')).toBeTruthy();
    expect(screen.queryByText('Whole bean light roast')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Whole bean light roast')).toBeTruthy();

    // Confirm deleting both comments
    fireEvent.click(screen.getByLabelText('Delete comment "Whole bean light roast"'));
    fireEvent.click(
      screen.getByLabelText('Confirm delete comment "Whole bean light roast"'),
    );
    fireEvent.click(screen.getByLabelText('Delete comment "Grind coarse"'));
    fireEvent.click(screen.getByLabelText('Confirm delete comment "Grind coarse"'));
    expect(await screen.findByText('No comments yet.')).toBeTruthy();
  });

  it('enables notifications from the Sync sheet when browser permission is granted', async () => {
    const originalNotification = globalThis.Notification;
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: { permission: 'default', requestPermission },
    });

    try {
      render(<App />);
      await waitFor(() => {
        expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      });

      fireEvent.click(screen.getByRole('button', { name: /Sync status:/i }));
      const toggle = await screen.findByRole('switch', { name: 'Notifications' });
      expect(toggle.getAttribute('aria-checked')).toBe('false');

      fireEvent.click(toggle);
      await waitFor(() => {
        expect(requestPermission).toHaveBeenCalledTimes(1);
        expect(toggle.getAttribute('aria-checked')).toBe('true');
      });
      expect(await screen.findByText('Send test notification')).toBeTruthy();
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        writable: true,
        value: originalNotification,
      });
    }
  });

  it('pastes bullet lists into composer to add multiple ordered tasks including completed ones', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const input = screen.getByPlaceholderText('Add an item…') as HTMLInputElement;
    fireEvent.paste(input, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain' ? '- Apples\n- [x] Bananas\n• Oat milk' : '',
      },
    });

    expect(await screen.findByText('Apples')).toBeTruthy();
    expect(screen.getByText('Oat milk')).toBeTruthy();
    expect(screen.getByText('Bananas')).toBeTruthy();
    expect(screen.getByText('Completed (1)')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Added 3 items');

    const activeItems = screen
      .getByRole('region', { name: 'Active items' })
      .querySelectorAll('.task-title-btn');
    expect(Array.from(activeItems).map((el) => el.textContent)).toEqual([
      'Apples',
      'Oat milk',
    ]);
  });

  it('strips a single pasted bullet without auto-submitting and leaves plain single-line paste default', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const input = screen.getByPlaceholderText('Add an item…') as HTMLInputElement;
    fireEvent.paste(input, {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? '- Sourdough' : ''),
      },
    });
    expect(input.value).toBe('Sourdough');
    expect(screen.getByText('Empty list')).toBeTruthy();

    fireEvent.change(input, { target: { value: '' } });
    const plainEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(plainEvent, 'clipboardData', {
      value: {
        getData: (type: string) => (type === 'text/plain' ? 'Coffee beans' : ''),
      },
    });
    input.dispatchEvent(plainEvent);
    expect(plainEvent.defaultPrevented).toBe(false);
    expect(screen.getByText('Empty list')).toBeTruthy();
  });

  it('supports page-level bulk paste when idle and ignores it when a drawer is open', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const dispatchWindowPaste = (text: string) => {
      const ev = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', {
        value: {
          getData: (type: string) => (type === 'text/plain' ? text : ''),
        },
      });
      window.dispatchEvent(ev);
      return ev;
    };

    // Ignored when Share drawer is open
    fireEvent.click(screen.getByLabelText('Share list'));
    await screen.findByText('Copy Link');
    const blockedEvent = dispatchWindowPaste('Item A\nItem B');
    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(screen.queryByText('Item A')).toBeNull();

    // Close drawer and paste again at page level
    fireEvent.click(screen.getByLabelText('Close Share'));
    const bulkEvent = dispatchWindowPaste('Item A\nItem B');
    expect(bulkEvent.defaultPrevented).toBe(true);
    expect(await screen.findByText('Item A')).toBeTruthy();
    expect(screen.getByText('Item B')).toBeTruthy();
  });

  it('supports creating sections, composer targeting, inline prefix, and headed paste', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    // Create first section via quiet "+ Add section" action (away from composer)
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add section' }));
    const secInput = await screen.findByLabelText('Section name');
    fireEvent.change(secInput, { target: { value: 'Meat' } });
    fireEvent.submit(secInput.closest('form')!);

    expect(await screen.findByRole('region', { name: 'Meat' })).toBeTruthy();

    // "+ Section" is no longer in the composer; it now lives in the Sections sidebar
    expect(screen.queryByRole('button', { name: '+ Section' })).toBeNull();
    const sectionsNav = screen.getByRole('navigation', { name: 'Sections' });

    // Target "Meat" from composer pill strip while on All view
    const targetGroup = screen.getByRole('group', { name: 'Target section' });
    fireEvent.click(targetGroup.querySelector('button')!);
    const composer = screen.getByPlaceholderText('Add to Meat…');
    fireEvent.change(composer, { target: { value: 'Chicken thighs' } });
    fireEvent.submit(composer.closest('form')!);

    const meatRegion = await screen.findByRole('region', { name: 'Meat' });
    expect(meatRegion.textContent).toContain('Chicken thighs');

    // Create a second section via the Sections sidebar and verify it focuses it & targets composer
    fireEvent.click(within(sectionsNav).getByRole('button', { name: '+ Add section' }));
    const secondSecInput = await within(sectionsNav).findByLabelText('Section name');
    fireEvent.change(secondSecInput, { target: { value: 'Bakery' } });
    fireEvent.submit(secondSecInput.closest('form')!);
    expect(await screen.findByRole('region', { name: 'Bakery' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Add to Bakery…')).toBeTruthy();
    // Focused section view hides duplicate composer target picker
    expect(screen.queryByRole('group', { name: 'Target section' })).toBeNull();

    // Inline prefix auto-creates "Produce"
    fireEvent.change(composer, { target: { value: 'Produce: Spinach' } });
    fireEvent.submit(composer.closest('form')!);
    // Switch back to All to verify Produce alongside Meat and Bakery
    fireEvent.click(within(sectionsNav).getByRole('button', { name: /All/ }));
    const produceRegion = await screen.findByRole('region', { name: 'Produce' });
    expect(produceRegion.textContent).toContain('Spinach');

    // Headed paste reuses Meat and Produce
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'produce:\n- Carrots\nmeat:\n- Ribeye'
            : '',
      },
    });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Produce' }).textContent).toContain('Carrots');
      expect(screen.getByRole('region', { name: 'Meat' }).textContent).toContain('Ribeye');
    });
  });

  it('supports reassigning, collapsing, reordering, completing/unchecking, and deleting sections', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'Meat:\n- Bacon\nProduce:\n- Broccoli'
            : '',
      },
    });

    expect(await screen.findByRole('region', { name: 'Meat' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Produce' })).toBeTruthy();

    // Move Produce up above Meat
    fireEvent.click(screen.getByLabelText('Manage section Produce'));
    fireEvent.click(await screen.findByRole('button', { name: 'Move up' }));
    await waitFor(() => {
      const regions = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'));
      expect(regions.indexOf('Produce')).toBeLessThan(regions.indexOf('Meat'));
    });

    // Reassign Bacon from Meat -> Produce during inline edit
    fireEvent.click(screen.getByText('Bacon'));
    const editGroup = await screen.findByRole('group', { name: 'Section for "Bacon"' });
    const produceChip = Array.from(editGroup.querySelectorAll('button')).find(
      (b) => b.textContent === 'Produce',
    )!;
    fireEvent.click(produceChip);

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Produce' }).textContent).toContain('Bacon');
    });

    // Collapse Produce hides its items
    fireEvent.click(screen.getByRole('button', { name: /Produce \(2\)/i }));
    expect(screen.queryByText('Broccoli')).toBeNull();
    // Re-expand Produce
    fireEvent.click(screen.getByRole('button', { name: /Produce \(2\)/i }));
    expect(await screen.findByText('Broccoli')).toBeTruthy();

    // Complete & uncheck Broccoli -> returns to Produce
    fireEvent.click(screen.getByLabelText('Complete "Broccoli"'));
    expect(await screen.findByText('Completed (1)')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Mark "Broccoli" incomplete'));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Produce' }).textContent).toContain('Broccoli');
    });

    // Delete Produce preserves Bacon and Broccoli as ungrouped active items
    // (manage bar stays open after Move up for quick repeated reorders)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Produce' })).toBeNull();
      const activeRegion = screen.getByRole('region', { name: 'Active items' });
      expect(activeRegion.textContent).toContain('Bacon');
      expect(activeRegion.textContent).toContain('Broccoli');
    });

    // Undo restores Produce above Meat with Bacon and Broccoli re-attached
    expect(await screen.findByText('Deleted section "Produce"')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      const produceRegion = screen.getByRole('region', { name: 'Produce' });
      expect(produceRegion.textContent).toContain('Bacon');
      expect(produceRegion.textContent).toContain('Broccoli');
      const regions = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'));
      expect(regions.indexOf('Produce')).toBeLessThan(regions.indexOf('Meat'));
    });
  });

  it('supports undoing single task deletes (with section and comments), LIFO deletes, and clear completed', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'Meat:\n- Ribeye\n- Bacon'
            : '',
      },
    });
    expect(await screen.findByText('Ribeye')).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();

    // Add a comment to Ribeye
    fireEvent.click(screen.getByLabelText('Comment on "Ribeye"'));
    const commentInput = await screen.findByPlaceholderText('Add a comment…');
    fireEvent.change(commentInput, { target: { value: 'Bone-in' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Bone-in')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close Comments'));

    // Delete Ribeye via inline edit, then delete Bacon -> LIFO Undo restores both
    fireEvent.click(screen.getByText('Ribeye'));
    fireEvent.click(await screen.findByLabelText('Delete "Ribeye"'));
    expect(await screen.findByText('Deleted "Ribeye"')).toBeTruthy();

    fireEvent.click(screen.getByText('Bacon'));
    fireEvent.click(await screen.findByLabelText('Delete "Bacon"'));
    expect(await screen.findByText('Deleted "Bacon"')).toBeTruthy();

    // Undo #1 restores Bacon
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Bacon')).toBeTruthy();
    expect(await screen.findByText('Deleted "Ribeye"')).toBeTruthy();

    // Undo #2 restores Ribeye inside Meat WITH its comment badge (1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Meat' }).textContent).toContain('Ribeye');
      expect(screen.getByLabelText('Comments on "Ribeye" (1)')).toBeTruthy();
    });

    // Complete Bacon, clear completed, then Undo restores it
    fireEvent.click(screen.getByLabelText('Complete "Bacon"'));
    fireEvent.click(await screen.findByRole('button', { name: 'Clear completed' }));
    expect(await screen.findByText('Cleared 1 completed item')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Completed (1)')).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();
  });

  it('supports drag and drop and keyboard reordering for tasks and sections', async () => {
    const mockRect = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 300,
        width: 300,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'Meat:\n- Bacon\n- Ribeye\nProduce:\n- Spinach'
            : '',
      },
    });

    expect(await screen.findByRole('region', { name: 'Meat' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Produce' })).toBeTruthy();

    // Assign rects so pointer drag hit-testing is deterministic in happy-dom
    const meatRegion = screen.getByRole('region', { name: 'Meat' });
    const produceRegion = screen.getByRole('region', { name: 'Produce' });
    const baconRow = screen.getByText('Bacon').closest('[data-task-id]') as HTMLElement;
    const ribeyeRow = screen.getByText('Ribeye').closest('[data-task-id]') as HTMLElement;
    const spinachRow = screen.getByText('Spinach').closest('[data-task-id]') as HTMLElement;

    vi.spyOn(meatRegion, 'getBoundingClientRect').mockImplementation(() => mockRect(0, 150));
    vi.spyOn(baconRow, 'getBoundingClientRect').mockImplementation(() => mockRect(40, 50));
    vi.spyOn(ribeyeRow, 'getBoundingClientRect').mockImplementation(() => mockRect(90, 50));
    vi.spyOn(produceRegion, 'getBoundingClientRect').mockImplementation(() => mockRect(180, 100));
    vi.spyOn(spinachRow, 'getBoundingClientRect').mockImplementation(() => mockRect(220, 50));

    // Drag Ribeye above Bacon inside Meat
    const ribeyeHandle = screen.getByLabelText('Reorder "Ribeye"');
    fireEvent.pointerDown(ribeyeHandle, { pointerId: 1, button: 0, clientX: 10, clientY: 115 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 10, clientY: 45 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 10, clientY: 45 });

    await waitFor(() => {
      const titles = Array.from(
        screen.getByRole('region', { name: 'Meat' }).querySelectorAll('.task-title-btn'),
      ).map((el) => el.textContent);
      expect(titles).toEqual(['Ribeye', 'Bacon']);
    });

    // Escape cancels an active drag without moving anything
    fireEvent.pointerDown(ribeyeHandle, { pointerId: 2, button: 0, clientX: 10, clientY: 45 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 10, clientY: 230 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 10, clientY: 230 });
    expect(screen.getByRole('region', { name: 'Meat' }).textContent).toContain('Ribeye');

    // Collapse Produce, then drag Bacon onto Produce -> moves AND auto-expands Produce
    fireEvent.click(screen.getByRole('button', { name: /Produce \(1\)/i }));
    expect(screen.queryByText('Spinach')).toBeNull();
    const baconHandle = screen.getByLabelText('Reorder "Bacon"');
    fireEvent.pointerDown(baconHandle, { pointerId: 3, button: 0, clientX: 10, clientY: 115 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 10, clientY: 200 });
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 10, clientY: 200 });

    await waitFor(() => {
      const produceTitles = Array.from(
        screen.getByRole('region', { name: 'Produce' }).querySelectorAll('.task-title-btn'),
      ).map((el) => el.textContent);
      expect(produceTitles).toEqual(['Bacon', 'Spinach']);
    });

    // Drag Produce section above Meat section
    const produceHandle = screen.getByLabelText('Reorder section "Produce"');
    fireEvent.pointerDown(produceHandle, { pointerId: 4, button: 0, clientX: 10, clientY: 200 });
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 10, clientY: 20 });
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 10, clientY: 20 });

    await waitFor(() => {
      const regions = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'));
      expect(regions.indexOf('Produce')).toBeLessThan(regions.indexOf('Meat'));
    });

    // Keyboard reorder moves Spinach above Bacon inside Produce
    const spinachHandle = screen.getByLabelText('Reorder "Spinach"');
    fireEvent.keyDown(spinachHandle, { key: 'ArrowUp' });
    await waitFor(() => {
      const produceTitles = Array.from(
        screen.getByRole('region', { name: 'Produce' }).querySelectorAll('.task-title-btn'),
      ).map((el) => el.textContent);
      expect(produceTitles).toEqual(['Spinach', 'Bacon']);
    });

    // Keyboard reorder on section handle moves Produce back below Meat
    fireEvent.keyDown(screen.getByLabelText('Reorder section "Produce"'), {
      key: 'ArrowDown',
    });
    await waitFor(() => {
      const regions = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'));
      expect(regions.indexOf('Meat')).toBeLessThan(regions.indexOf('Produce'));
    });
  });

  it('switches target section picker from pills to a dropdown when more than 4 sections exist', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'Produce:\n- Apples\nMeat:\n- Chicken\nDairy:\n- Milk\nBakery:\n- Bread'
            : '',
      },
    });

    // At 4 sections, keep the pill strip
    expect(await screen.findByRole('group', { name: 'Target section' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Target section' })).toBeNull();

    // Adding a 5th section via the Sections sidebar focuses it; switching back to All shows the dropdown
    const sectionsNav = screen.getByRole('navigation', { name: 'Sections' });
    fireEvent.click(within(sectionsNav).getByRole('button', { name: '+ Add section' }));
    const secInput = await within(sectionsNav).findByLabelText('Section name');
    fireEvent.change(secInput, { target: { value: 'Frozen' } });
    fireEvent.submit(secInput.closest('form')!);

    expect(await screen.findByPlaceholderText('Add to Frozen…')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Target section' })).toBeNull();

    fireEvent.click(within(sectionsNav).getByRole('button', { name: /All/ }));

    const select = (await screen.findByRole('combobox', {
      name: 'Target section',
    })) as HTMLSelectElement;
    expect(screen.queryByRole('group', { name: 'Target section' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Section' })).toBeNull();
    expect(select.options[0].textContent).toBe('No section');

    // Change target via dropdown and add an item into Dairy
    const dairyOption = Array.from(select.options).find((o) => o.textContent === 'Dairy')!;
    fireEvent.change(select, { target: { value: dairyOption.value } });
    fireEvent.change(screen.getByPlaceholderText('Add to Dairy…'), {
      target: { value: 'Yogurt' },
    });
    fireEvent.submit(screen.getByPlaceholderText('Add to Dairy…').closest('form')!);
    expect((await screen.findByRole('region', { name: 'Dairy' })).textContent).toContain('Yogurt');

    // Clear target back to No section
    fireEvent.change(select, { target: { value: '' } });
    expect(screen.getByPlaceholderText('Add an item…')).toBeTruthy();

    // Task inline editor also switches to a neutral dropdown past 4 sections
    fireEvent.click(screen.getByText('Yogurt'));
    const taskSelect = (await screen.findByRole('combobox', {
      name: 'Section for "Yogurt"',
    })) as HTMLSelectElement;
    expect(screen.queryByRole('group', { name: 'Section for "Yogurt"' })).toBeNull();
    expect(taskSelect.getAttribute('data-active')).toBeNull();
    expect(taskSelect.options[0].textContent).toBe('No section');

    // Simulating pointerdown + input blur before choosing keeps editing open
    const editInput = screen.getByLabelText('Edit "Yogurt"');
    fireEvent.pointerDown(taskSelect);
    fireEvent.blur(editInput, { relatedTarget: null });
    expect(screen.getByRole('combobox', { name: 'Section for "Yogurt"' })).toBeTruthy();

    // Reassign Yogurt from Dairy -> Bakery via dropdown
    const bakeryOption = Array.from(taskSelect.options).find((o) => o.textContent === 'Bakery')!;
    fireEvent.change(taskSelect, { target: { value: bakeryOption.value } });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Bakery' }).textContent).toContain('Yogurt');
      expect(screen.queryByRole('combobox', { name: 'Section for "Yogurt"' })).toBeNull();
    });
  });

  it('filters sections via sidebar and mobile drawer, scopes completed clearing, and falls back to All on delete', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    // Add one ungrouped item plus two sections
    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(composer, { target: { value: 'Soap' } });
    fireEvent.submit(composer.closest('form')!);
    fireEvent.paste(composer, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? 'Meat:\n- Ribeye\n- Bacon\nProduce:\n- Spinach'
            : '',
      },
    });
    expect(await screen.findByText('Ribeye')).toBeTruthy();
    expect(screen.getByText('Spinach')).toBeTruthy();

    // Complete one item in Meat and one in Produce
    fireEvent.click(screen.getByLabelText('Complete "Bacon"'));
    fireEvent.click(screen.getByLabelText('Complete "Spinach"'));
    expect(await screen.findByText('Completed (2)')).toBeTruthy();

    // Filter to Meat via sidebar rail
    const sectionsNav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(sectionsNav).getByRole('button', { name: /No section/ })).toBeTruthy();
    fireEvent.click(within(sectionsNav).getByRole('button', { name: /Meat/ }));

    expect(screen.getByRole('region', { name: 'Meat' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Produce' })).toBeNull();
    expect(screen.queryByText('Soap')).toBeNull();
    expect(screen.getByText('Completed (1)')).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();
    expect(screen.queryByText('Spinach')).toBeNull();
    expect(screen.getByPlaceholderText('Add to Meat…')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Target section' })).toBeNull();

    // Clearing completed in Meat only clears Bacon, leaving Spinach in Produce
    fireEvent.click(screen.getByRole('button', { name: 'Clear completed' }));
    expect(await screen.findByText('Cleared 1 completed item')).toBeTruthy();

    // Switch to Produce via the mobile drawer trigger and confirm Spinach is still completed
    fireEvent.click(screen.getByRole('button', { name: /Sections: Meat\. Switch section\./i }));
    const drawer = await screen.findByRole('dialog', { name: 'Sections' });
    fireEvent.click(within(drawer).getByRole('button', { name: /Produce/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Sections' })).toBeNull();
      expect(screen.getByRole('region', { name: 'Produce' })).toBeTruthy();
      expect(screen.getByText('Spinach')).toBeTruthy();
      expect(screen.getByText('Completed (1)')).toBeTruthy();
    });

    // Deleting the focused section falls back cleanly to All view
    fireEvent.click(screen.getByLabelText('Manage section Produce'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Meat' })).toBeTruthy();
      expect(screen.getByText('Soap')).toBeTruthy();
      expect(screen.getByText('Spinach')).toBeTruthy();
    });

    // Undoing restores Produce (and returns to the focused section view)
    expect(await screen.findByText('Deleted section "Produce"')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Produce' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Meat' })).toBeNull();
      expect(screen.getByText('Spinach')).toBeTruthy();
    });

    // Delete Produce again so we can verify the No section view
    fireEvent.click(screen.getByLabelText('Manage section Produce'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Meat' })).toBeTruthy();
      expect(screen.getByText('Soap')).toBeTruthy();
      expect(screen.getByText('Spinach')).toBeTruthy();
    });

    // No section view shows ungrouped items (Soap and Spinach)
    fireEvent.click(within(sectionsNav).getByRole('button', { name: /No section/ }));
    expect(screen.queryByRole('region', { name: 'Meat' })).toBeNull();
    expect(screen.getByText('Soap')).toBeTruthy();
    expect(screen.getByText('Spinach')).toBeTruthy();
  });

  it('requires confirmation to remove a list and supports Undo, Recently removed restore, and confirmed permanent delete', async () => {
    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });
    const firstHash = window.location.hash;

    const titleInput = screen.getByLabelText('List title');
    fireEvent.focus(titleInput);
    fireEvent.change(titleInput, { target: { value: 'Groceries' } });
    fireEvent.blur(titleInput);

    const composer = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(composer, { target: { value: 'Sourdough' } });
    fireEvent.submit(composer.closest('form')!);
    expect(await screen.findByText('Sourdough')).toBeTruthy();

    // Open Lists drawer; first tap asks for confirmation and does NOT remove
    fireEvent.click(screen.getByLabelText('Open lists'));
    const listsDialog = await screen.findByRole('dialog', { name: 'Lists' });
    fireEvent.click(
      await within(listsDialog).findByLabelText('Remove "Groceries" from device'),
    );
    expect(within(listsDialog).getByText('Remove from your lists? You can restore it below.')).toBeTruthy();
    expect(await getAllLists()).toHaveLength(1);

    // Cancel keeps the list
    fireEvent.click(within(listsDialog).getByRole('button', { name: 'Cancel' }));
    expect(within(listsDialog).getByText('Groceries')).toBeTruthy();

    // Confirm removal shows Undo right inside the drawer and moves list to Recently removed
    fireEvent.click(within(listsDialog).getByLabelText('Remove "Groceries" from device'));
    fireEvent.click(within(listsDialog).getByLabelText('Confirm remove "Groceries" from device'));

    expect(await within(listsDialog).findByText('Removed "Groceries"')).toBeTruthy();
    expect(await within(listsDialog).findByRole('button', { name: /Recently removed \(1\)/i })).toBeTruthy();
    expect(window.location.hash).not.toBe(firstHash);

    // Undo restores Groceries AND switches back to it with its task intact
    fireEvent.click(within(listsDialog).getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(window.location.hash).toBe(firstHash);
      expect(within(listsDialog).queryByText('Removed "Groceries"')).toBeNull();
    });
    expect(within(listsDialog).getByText('Groceries')).toBeTruthy();
    expect(within(listsDialog).queryByRole('button', { name: /Recently removed/i })).toBeNull();

    // Remove again, close drawer -> Undo toast appears on main screen
    fireEvent.click(within(listsDialog).getByLabelText('Remove "Groceries" from device'));
    fireEvent.click(within(listsDialog).getByLabelText('Confirm remove "Groceries" from device'));
    expect(await within(listsDialog).findByText('Removed "Groceries"')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close Lists'));
    expect(await screen.findByText('Removed "Groceries"')).toBeTruthy();

    // Reopen Lists, expand Recently removed, and Restore
    fireEvent.click(screen.getByLabelText('Open lists'));
    const reopenedDialog = await screen.findByRole('dialog', { name: 'Lists' });
    fireEvent.click(await within(reopenedDialog).findByRole('button', { name: /Recently removed \(1\)/i }));
    fireEvent.click(within(reopenedDialog).getByLabelText('Restore "Groceries"'));
    await waitFor(() => {
      expect(within(reopenedDialog).getByText('Groceries')).toBeTruthy();
      expect(within(reopenedDialog).queryByRole('button', { name: /Recently removed/i })).toBeNull();
    });

    // Remove once more, then permanently delete with confirmation
    fireEvent.click(within(reopenedDialog).getByLabelText('Remove "Groceries" from device'));
    fireEvent.click(within(reopenedDialog).getByLabelText('Confirm remove "Groceries" from device'));
    fireEvent.click(await within(reopenedDialog).findByRole('button', { name: /Recently removed \(1\)/i }));
    fireEvent.click(within(reopenedDialog).getByLabelText('Delete "Groceries" permanently'));
    expect(within(reopenedDialog).getByText('Delete from this device permanently?')).toBeTruthy();
    fireEvent.click(within(reopenedDialog).getByLabelText('Confirm delete "Groceries" permanently'));

    await waitFor(async () => {
      expect(await getRemovedLists()).toHaveLength(0);
      expect(within(reopenedDialog).queryByRole('button', { name: /Recently removed/i })).toBeNull();
    });
  });

  it('supports undoing and redoing accidental task edits via header button, keyboard, and shake to undo', async () => {
    Object.defineProperty(window, 'DeviceMotionEvent', {
      configurable: true,
      writable: true,
      value: class FakeDeviceMotionEvent extends Event {},
    });

    render(<App />);
    await waitFor(async () => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
      expect(await getAllLists()).toHaveLength(1);
    });

    // Add a task
    const input = screen.getByPlaceholderText('Add an item…');
    fireEvent.change(input, { target: { value: 'Buy oat milk' } });
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Buy oat milk')).toBeTruthy();

    // Edit the task by accident
    fireEvent.click(screen.getByText('Buy oat milk'));
    const editInput = (await screen.findByLabelText('Edit "Buy oat milk"')) as HTMLInputElement;
    fireEvent.change(editInput, { target: { value: 'oops typo' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(await screen.findByText('oops typo')).toBeTruthy();

    // Header Undo button reflects what the task used to have
    const headerUndoBtn = screen.getByLabelText('Undo: Edited "Buy oat milk"');
    fireEvent.click(headerUndoBtn);
    expect(await screen.findByText('Buy oat milk')).toBeTruthy();

    // Redo toast appears and lets the user reapply the edit
    expect(await screen.findByText('Undid: Edited "Buy oat milk"')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(await screen.findByText('oops typo')).toBeTruthy();

    // Cmd/Ctrl+Z undoes and Cmd/Ctrl+Shift+Z redoes
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(await screen.findByText('Buy oat milk')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    expect(await screen.findByText('oops typo')).toBeTruthy();

    // Shake to undo opens confirmation dialog showing previous task text
    const emitPeak = (x: number) => {
      const event = new Event('devicemotion') as DeviceMotionEvent;
      Object.defineProperty(event, 'acceleration', {
        configurable: true,
        value: { x, y: 0, z: 0 },
      });
      window.dispatchEvent(event);
    };
    emitPeak(22);
    await new Promise((r) => setTimeout(r, 100));
    emitPeak(-22);

    const shakeDialog = await screen.findByRole('alertdialog', { name: 'Undo' });
    expect(within(shakeDialog).getByText('Edited "Buy oat milk"')).toBeTruthy();
    fireEvent.click(within(shakeDialog).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Buy oat milk')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
