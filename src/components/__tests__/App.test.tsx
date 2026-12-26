// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { deleteListEntry, getAllLists } from '../../storage/listIndex';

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
    const editInput = await screen.findByLabelText('Edit "Oat milk"');
    fireEvent.change(editInput, { target: { value: 'Barista oat milk' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(await screen.findByText('Barista oat milk')).toBeTruthy();

    // Toggle complete
    fireEvent.click(screen.getByLabelText('Complete "Barista oat milk"'));
    expect(await screen.findByText('Completed (1)')).toBeTruthy();

    // Delete
    fireEvent.click(screen.getByLabelText('Delete "Barista oat milk"'));
    expect(await screen.findByText('Empty list')).toBeTruthy();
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

  it('validates, adds, and removes wss:// relays in the relay settings drawer', async () => {
    render(<App />);
    await waitFor(() => {
      expect(window.location.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    });

    fireEvent.click(screen.getByRole('button', { name: /Sync status:/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Sync relays/i }));
    const relayInput = await screen.findByLabelText('Relay WebSocket URL');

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

    // Remove wss://
    fireEvent.click(screen.getByLabelText('Remove relay wss://relay.home.ts.net'));
    await waitFor(() => {
      expect(screen.queryByText('wss://relay.home.ts.net')).toBeNull();
    });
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
});
