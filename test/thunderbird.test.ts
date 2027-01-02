import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createDraftOpener, openAnalysis, type ComposeDetails } from '../extensions/thunderbird/thunderbirdApi';
import { loadMessage, readSelection } from '../extensions/thunderbird/selection';
import { campaignSignal, findCampaigns } from '../src/core/campaigns';
import { readMail } from '../src/core/readMail';

const original = new File(['raw email'], 'message.eml');

function fakeCompose() {
  const calls: ComposeDetails[] = [];
  return { calls, compose: { beginNew: vi.fn(async (details: ComposeDetails) => { calls.push(details); }) } };
}

describe('createDraftOpener', () => {
  it('opens a draft with the original attached', async () => {
    const { calls, compose } = fakeCompose();
    await createDraftOpener({ compose }, original).openDraft({ to: 'a@b.example', subject: 'S', body: 'B', attachOriginal: true });
    expect(calls).toEqual([
      { to: 'a@b.example', subject: 'S', plainTextBody: 'B', isPlainText: true, attachments: [{ file: original, name: 'original-email.eml' }] },
    ]);
  });

  it('never attaches the original to an abuse draft, which has no recipient yet', async () => {
    const { calls, compose } = fakeCompose();
    await createDraftOpener({ compose }, original).openDraft({ to: null, subject: 'S', body: 'B', attachOriginal: false });
    expect(calls[0]).toEqual({ subject: 'S', plainTextBody: 'B', isPlainText: true });
  });
});

describe('openAnalysis', () => {
  function fakeApi(messages: { id: number }[], id?: string) {
    const create = vi.fn(async (_options: { url: string }) => undefined);
    return {
      messageDisplay: { getDisplayedMessages: vi.fn(async () => ({ messages })) },
      mailTabs: { getSelectedMessages: vi.fn(async () => ({ messages, id })) },
      messages: {
        continueList: vi.fn(async () => ({ messages: [{ id: 201 }], id: 'more' })),
        abortList: vi.fn(async () => undefined),
      },
      tabs: { create },
    };
  }

  it('opens the page for a single email', async () => {
    const api = fakeApi([{ id: 42 }]);
    await openAnalysis(api, 7);
    expect(api.tabs.create).toHaveBeenCalledWith({ url: 'page.html?id=42' });
    expect(api.mailTabs.getSelectedMessages).not.toHaveBeenCalled();
  });

  it('passes only unique valid selected IDs, in order', async () => {
    const api = fakeApi([8, 8, 0, -1, 3.5, 2].map(id => ({ id, subject: 'private' })));
    await openAnalysis(api, 7, true);
    expect(api.mailTabs.getSelectedMessages).toHaveBeenCalledWith(7);
    expect(api.messageDisplay.getDisplayedMessages).not.toHaveBeenCalled();
    expect(api.tabs.create).toHaveBeenCalledWith({ url: 'page.html?id=8&id=2' });
  });

  it('stops paging past 200, releases the cursor and flags truncation', async () => {
    const api = fakeApi(Array.from({ length: 200 }, (_, i) => ({ id: i + 1 })), 'next');
    await openAnalysis(api, 7, true);
    expect(api.messages.continueList).toHaveBeenCalledWith('next');
    expect(api.messages.abortList).toHaveBeenCalledWith('more');
    const url = new URL(api.tabs.create.mock.calls[0][0].url, 'https://test.example');
    expect(url.searchParams.getAll('id')).toHaveLength(200);
    expect(url.searchParams.get('limited')).toBe('1');
  });

  it('handles empty and expired selections without reading the whole folder', async () => {
    const api = fakeApi([]);
    await openAnalysis(api, 7, true);
    expect(api.tabs.create).toHaveBeenCalledWith({ url: 'page.html?error=selection' });
    const stale = fakeApi([{ id: 2 }], 'stale');
    stale.messages.continueList.mockRejectedValueOnce(new Error());
    await openAnalysis(stale, 7, true);
    expect(stale.messages.abortList).toHaveBeenCalledWith('stale');
    expect(stale.tabs.create).toHaveBeenCalledWith({ url: 'page.html?error=selection' });
  });
});

describe('Thunderbird batch', () => {
  function mailbox() {
    const { compose, calls } = fakeCompose();
    const files = [1, 2].map(id => new File([
      `From: Service <info@sender.example>\r\nMessage-ID: <${id}@sender.example>\r\nSubject: Vorgang ${id}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n`,
      'Ihre DHL Sendung wartet auf die Zustellung. Zur erneuten Zustellung ist eine Nachzahlung von 2,99 EUR erforderlich. Bitte bestätigen Sie die Zahlung heute über den folgenden Link.',
      `<a href="https://pickup.example/pay?ref=${id}">Zur Zahlung</a>`,
    ], 'original.eml'));
    const getRaw = vi.fn(async (id: number) => {
      if (!files[id - 1]) throw new Error('Gone');
      return files[id - 1];
    });
    const messages = { getRaw, continueList: vi.fn(), abortList: vi.fn() };
    return { files, calls, getRaw, load: (id: number, name: string) => loadMessage({ messages, compose }, id, name) };
  }

  it('matches web results, tolerates missing mail and only drafts the chosen original', async () => {
    const { load, files, calls } = mailbox();
    const rows = [];
    for await (const row of readSelection([2, 3, 1], load)) rows.push(row);
    expect(rows[1].cause).toBeInstanceOf(Error);
    expect(rows[0].report).toEqual(await readMail('web.eml', await files[1].arrayBuffer()));
    expect(findCampaigns(rows.map(row => row.report && campaignSignal(row.report)))[0]?.members).toEqual([0, 2]);
    expect(calls).toHaveLength(0);
    await rows[0].source!.drafts!.openDraft({ to: null, subject: 'S', body: 'B', attachOriginal: true });
    expect(calls[0].attachments![0].file).toBe(files[1]);
  });

  it('keeps completed rows and stops before requesting another message', async () => {
    const { load, getRaw } = mailbox();
    const controller = new AbortController();
    const rows = readSelection([1, 2], load, controller.signal);
    expect((await rows.next()).value).toHaveProperty('report');
    controller.abort();
    expect((await rows.next()).done).toBe(true);
    expect(getRaw).toHaveBeenCalledTimes(1);
  });

  it('discards a message that finishes loading after cancellation', async () => {
    const { load, getRaw } = mailbox();
    const controller = new AbortController();
    const rows = readSelection([1, 2], load, controller.signal);
    const pending = rows.next();
    controller.abort();
    expect((await pending).done).toBe(true);
    expect(getRaw).toHaveBeenCalledTimes(1);
  });
});

describe('manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extensions/thunderbird/public/manifest.json', import.meta.url), 'utf8'));

  it('offers the main toolbar and the message button', () => {
    expect(manifest.action.default_label).toBe('SMT Watcher');
    expect(manifest.message_display_action.default_label).toBe('SMT Watcher');
  });

  it('requests no permission to send, to read other data or to reach other servers', () => {
    expect(manifest.permissions).toEqual(['messagesRead', 'compose']);
    // The build replaces this placeholder with VITE_SITE_URL from .env.local.
    expect(manifest.host_permissions).toEqual(['https://smtw.example.org/*']);
  });
});
