import { MAX_BATCH } from '../../src/core/batch';
import { readMail } from '../../src/core/readMail';
import type { ImageDecoder } from '../../src/core/qr';
import type { MailSource } from '../../src/reportView';
import { createDraftOpener, type ThunderbirdApi } from './thunderbirdApi';

export async function loadMessage(api: Pick<ThunderbirdApi, 'messages' | 'compose'>, id: number, fileName: string): Promise<MailSource> {
  const file = await api.messages.getRaw(id, { data_format: 'File' });
  return { fileName, data: await file.arrayBuffer(), drafts: createDraftOpener(api, file) };
}

/** Read sequentially, keeping errors local to one row and drafts bound to the original. */
export async function* readSelection(
  ids: number[], load: (id: number, fileName: string) => Promise<MailSource>,
  signal?: AbortSignal, scanWith?: ImageDecoder,
) {
  for (const [index, id] of ids.slice(0, MAX_BATCH).entries()) {
    if (signal?.aborted) return;
    const fileName = ids.length === 1 ? 'message.eml' : `message-${index + 1}.eml`;
    try {
      const source = await load(id, fileName);
      if (signal?.aborted) return;
      const report = await readMail(source.fileName, source.data, scanWith);
      if (signal?.aborted) return;
      yield { fileName, report, source };
    } catch (cause) {
      if (signal?.aborted) return;
      yield { fileName, cause };
    }
  }
}
