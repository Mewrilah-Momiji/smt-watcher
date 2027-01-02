import type { DraftOpener, EmailDraft } from '../../src/reportView';
import { MAX_BATCH } from '../../src/core/batch';

interface MessageList {
  id?: string | null;
  messages: { id: number }[];
}

interface Button {
  onClicked: { addListener(listener: (tab: { id: number }) => void): void };
}

/** The parts of the Thunderbird API this extension uses. It has no permission to send. */
export interface ThunderbirdApi {
  messages: {
    getRaw(messageId: number, options: { data_format: 'File' }): Promise<File>;
    continueList(id: string): Promise<MessageList>;
    abortList(id: string): Promise<void>;
  };
  messageDisplay: {
    getDisplayedMessages(tabId?: number): Promise<MessageList>;
  };
  action: Button;
  messageDisplayAction: Button;
  mailTabs: {
    getSelectedMessages(tabId: number): Promise<MessageList>;
  };
  compose: {
    beginNew(details: ComposeDetails): Promise<unknown>;
  };
  tabs: {
    create(properties: { url: string }): Promise<unknown>;
  };
}

export interface ComposeDetails {
  to?: string;
  subject: string;
  plainTextBody: string;
  isPlainText: true;
  attachments?: { file: File; name: string }[];
}

export function createDraftOpener(api: Pick<ThunderbirdApi, 'compose'>, original: File): DraftOpener {
  return {
    async openDraft(draft: EmailDraft): Promise<void> {
      const details: ComposeDetails = {
        subject: draft.subject,
        plainTextBody: draft.body,
        isPlainText: true,
      };
      if (draft.to) details.to = draft.to;
      if (draft.attachOriginal) details.attachments = [{ file: original, name: 'original-email.eml' }];
      await api.compose.beginNew(details);
    },
  };
}

/** Snapshot only the IDs. Never fall back to reading the entire folder. */
export async function openAnalysis(
  api: Pick<ThunderbirdApi, 'messageDisplay' | 'mailTabs' | 'tabs'> & {
    messages: Pick<ThunderbirdApi['messages'], 'continueList' | 'abortList'>;
  },
  tabId: number, selected = false,
): Promise<void> {
  const ids = new Set<number>();
  let cursor: string | null | undefined;
  let suffix = 'error=selection';
  try {
    let page = selected ? await api.mailTabs.getSelectedMessages(tabId) : await api.messageDisplay.getDisplayedMessages(tabId);
    for (;;) {
      cursor = page.id;
      for (const { id } of page.messages) {
        if (Number.isSafeInteger(id) && id > 0) ids.add(id);
        if (ids.size > MAX_BATCH) break;
      }
      if (!cursor || ids.size > MAX_BATCH) break;
      page = await api.messages.continueList(cursor);
    }
    if (ids.size) {
      const params = new URLSearchParams();
      for (const id of [...ids].slice(0, MAX_BATCH)) params.append('id', String(id));
      if (ids.size > MAX_BATCH) params.set('limited', '1');
      suffix = params.toString();
    }
  } catch {
    // The original tab or selection may have disappeared while paging.
  } finally {
    if (cursor) await api.messages.abortList(cursor).catch(() => undefined);
  }
  await api.tabs.create({ url: `page.html?${suffix}` });
}

export function getApi(): ThunderbirdApi {
  return (globalThis as unknown as { messenger: ThunderbirdApi }).messenger;
}
