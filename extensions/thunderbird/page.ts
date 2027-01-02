import '../../src/style.css';
import { renderBatch, type Batch, type BatchEntry } from '../../src/batchView';
import { setupControls } from '../../src/chrome';
import { MAX_BATCH } from '../../src/core/batch';
import { MailReadError } from '../../src/core/readMail';
import { t } from '../../src/i18n';
import { renderResult } from '../../src/resultView';
import { loadMessage, readSelection } from './selection';
import { getApi } from './thunderbirdApi';

const error = document.querySelector<HTMLParagraphElement>('#error')!;
const result = document.querySelector<HTMLElement>('#result')!;

const reading = document.querySelector<HTMLElement>('#reading')!;
const progress = reading.querySelector('progress')!;
const stop = reading.querySelector('button')!;
const controller = new AbortController();
let batch: Batch | undefined;
let shown: Extract<BatchEntry, { report: unknown }> | undefined;
let failure: (() => string) | null = null;

function updateProgress(): void {
  const label = t().batch.reading(progress.value + 1, progress.max);
  reading.querySelector('p')!.textContent = label;
  progress.setAttribute('aria-label', label);
  stop.textContent = t().selection.stop;
}

function showBatch(): void {
  shown = undefined;
  renderBatch(result, batch!, MAX_BATCH, entry => {
    if (!('report' in entry)) return;
    history.pushState(null, '', location.href);
    shown = entry;
    renderResult(result, entry.report, entry.source, { backToList: showBatch });
  });
}

function refresh(): void {
  if (!reading.hidden) updateProgress();
  else if (failure) showError(failure);
  else if (shown) renderResult(result, shown.report, shown.source, { keepView: true, backToList: batch && showBatch });
  else if (batch) showBatch();
}

setupControls(refresh, refresh);
stop.addEventListener('click', () => {
  controller.abort();
  stop.disabled = true;
});

function showError(message: () => string): void {
  failure = message;
  error.textContent = message();
  error.hidden = false;
}

async function start(): Promise<void> {
  const parameters = new URLSearchParams(location.search);
  const ids = [...new Set(parameters.getAll('id').map(Number))];
  if (!ids.length || ids.length > MAX_BATCH || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    showError(() => t().selection.select);
    return;
  }

  const api = getApi();
  const entries: BatchEntry[] = [];
  progress.max = ids.length;
  progress.value = 0;
  reading.hidden = ids.length === 1;
  const load = (id: number, name: string) => {
    if (!reading.hidden) updateProgress();
    return loadMessage(api, id, name);
  };
  for await (const entry of readSelection(ids, load, controller.signal)) {
    if (entry.report) entries.push({ fileName: entry.fileName, report: entry.report, source: entry.source });
    else {
      const { cause } = entry;
      entries.push({ fileName: entry.fileName, failure: () => cause instanceof MailReadError ? t().errors[cause.code] : t().emailFailed });
    }
    progress.value = entries.length;
    if (entries.length < ids.length) await new Promise(resolve => setTimeout(resolve, 0));
  }
  reading.hidden = true;
  const first = entries[0];
  if (!first) return showError(() => t().selection.stopped);
  if (ids.length === 1) {
    if ('failure' in first) return showError(first.failure);
    shown = first;
    return renderResult(result, first.report, first.source);
  }
  batch = { entries, skipped: 0, selection: { stopped: controller.signal.aborted, limited: parameters.has('limited') } };
  showBatch();
}

start().catch((cause) => {
  reading.hidden = true;
  showError(() => (cause instanceof MailReadError ? t().errors[cause.code] : t().emailFailed));
});
