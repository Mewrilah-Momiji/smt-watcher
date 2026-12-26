import './style.css';
import { setupControls } from './chrome';
import { SENDER_DB_ENABLED } from './core/contribution';
import { applyPageTitle, getLang, t } from './i18n';
import { LEGAL_NOTICES } from './legalNotices';
import { solvePuzzle } from './puzzle.js';
import { fixRootLinks, ROOT, useLanguagePage } from './languagePage';

// The operator's details are settings in .env.local, so that a copy of the code does not carry them. The build checks that they are set.
const NAME = import.meta.env.VITE_OPERATOR_NAME ?? '';
const OPERATOR = [NAME, import.meta.env.VITE_OPERATOR_STREET ?? '', import.meta.env.VITE_OPERATOR_CITY ?? ''];
// Put together in the browser; see vite.config.ts.
declare const __OPERATOR_EMAIL_CODES__: number[];
// The shift keeps the minifier from joining the address at build time.
const EMAIL = __OPERATOR_EMAIL_CODES__.map((code) => String.fromCharCode(code - 1)).join('');
const STATUSES = ['sent', 'invalid', 'busy', 'failed'] as const;
type Status = (typeof STATUSES)[number];

function el(tag: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function contact(): HTMLElement {
  const address = el('address');
  for (const line of OPERATOR) address.append(line, el('br'));
  const mail = el('a', EMAIL) as HTMLAnchorElement;
  mail.href = `mailto:${EMAIL}`;
  address.append(mail);
  return address;
}

function formField(label: string, control: HTMLInputElement | HTMLTextAreaElement, name: string, draft: FormData | null): HTMLElement {
  control.name = name;
  control.id = `contact-${name}`;
  const entry = draft?.get(name);
  if (typeof entry === 'string') control.value = entry;
  const wrapper = el('label', label);
  wrapper.className = 'contact-field';
  wrapper.append(control);
  return wrapper;
}

async function post(data: URLSearchParams): Promise<Record<string, unknown>> {
  const response = await fetch('contact.php', { method: 'POST', headers: { Accept: 'application/json' }, body: data, cache: 'no-store' });
  return response.json();
}

// A form from the server that works once, with its puzzle solved. It starts as soon as somebody clicks into a field.
let pass: Promise<{ form: string; answer: string }> | null = null;
function prepare(): Promise<{ form: string; answer: string }> {
  pass ??= (async () => {
    const { form, bits } = await post(new URLSearchParams({ want: 'form' })) as { form: string; bits: number };
    // The server takes nothing that was filled in within three seconds.
    const [answer] = await Promise.all([solvePuzzle(form, bits), new Promise((done) => setTimeout(done, 3200))]);
    return { form, answer: String(answer) };
  })();
  pass.catch(() => { pass = null; });
  return pass;
}

async function send(form: HTMLFormElement): Promise<Status> {
  const data = [...new FormData(form)].map(([name, value]) => [name, String(value)]);
  try {
    // If the form was open for too long, once more with a new one.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { form: number, answer } = await prepare();
      pass = null;
      const { result } = await post(new URLSearchParams([...data, ['form', number], ['answer', answer]]));
      if (result !== 'expired') return STATUSES.find((value) => value === result) ?? 'failed';
    }
  } catch {
    // No connection, or no answer from the server
  }
  return 'failed';
}

function statusNotice(status: Status): HTMLElement {
  const notice = el('p', t().legal.contact.status[status]);
  notice.setAttribute('role', 'status');
  notice.className = status === 'sent' ? 'contact-sent' : 'contact-error';
  return notice;
}

function contactForm(draft: FormData | null): HTMLElement {
  const m = t().legal.contact;
  const form = el('form') as HTMLFormElement;
  form.id = 'contact';
  form.method = 'post';
  form.action = 'contact.php';

  const params = new URLSearchParams(location.search);
  const status = STATUSES.find((value) => value === params.get('contact'));
  if (status) form.append(statusNotice(status));

  const name = document.createElement('input');
  name.autocomplete = 'name';
  name.maxLength = 200;
  const email = document.createElement('input');
  email.type = 'email';
  email.required = true;
  email.autocomplete = 'email';
  const message = document.createElement('textarea');
  message.required = true;
  message.rows = 6;
  message.maxLength = 5000;

  // People never see this field, but simple bots fill it in.
  const trap = document.createElement('input');
  trap.name = 'website';
  trap.tabIndex = -1;
  trap.autocomplete = 'off';
  const trapLabel = el('label', 'Website');
  trapLabel.className = 'contact-trap';
  trapLabel.setAttribute('aria-hidden', 'true');
  trapLabel.append(trap);

  // A translation error gets its own subject on the server, with the language and the page it was seen on.
  const topicFields: HTMLElement[] = [];
  if (params.get('topic') === 'translation') {
    form.append(el('p', m.translationNote(t().reportLanguages[getLang()])));
    const page = params.get('page') ?? '';
    for (const [name, value] of [['topic', 'translation'], ['lang', getLang()], ['page', /^[\w-]+\.html$/.test(page) ? page : '']]) {
      const hidden = document.createElement('input');
      hidden.type = 'hidden';
      hidden.name = name;
      hidden.value = value;
      topicFields.push(hidden);
    }
  }

  const submit = el('button', m.send) as HTMLButtonElement;
  submit.type = 'submit';
  submit.className = 'btn';

  form.addEventListener('focusin', () => void prepare().catch(() => {}));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    const result = await send(form);
    submit.disabled = false;
    // The language may have changed meanwhile, which replaces the form.
    const current = document.querySelector<HTMLFormElement>('#contact') ?? form;
    if (result === 'sent') for (const field of [name, email, message]) current.querySelector<HTMLInputElement>(`#${field.id}`)!.value = '';
    current.querySelector('[role="status"]')?.remove();
    const notice = statusNotice(result);
    current.prepend(notice);
    notice.scrollIntoView({ block: 'nearest' });
  });

  form.append(
    formField(m.name, name, 'name', draft),
    formField(m.email, email, 'email', draft),
    formField(m.message, message, 'message', draft),
    trapLabel,
    ...topicFields,
    el('p', m.note),
    submit,
  );
  return form;
}

function list(tag: 'ol' | 'ul', items: string[] = []): HTMLElement[] {
  if (items.length === 0) return [];
  const node = el(tag);
  node.append(...items.map((item) => el('li', item)));
  return [node];
}

function help(): HTMLElement[] {
  const m = t().help;
  const sections = m.sections.flatMap(({ title, steps, points, paragraphs = [] }) => [
    el('h2', title),
    ...list('ol', steps),
    ...list('ul', points),
    ...paragraphs.map((text) => el('p', text)),
  ]);
  const privacy = el('a', m.data.more) as HTMLAnchorElement;
  privacy.href = `${ROOT}privacy.html`;
  const more = el('p');
  more.append(privacy);
  const data = [...m.data.points.slice(0, 1), ...(SENDER_DB_ENABLED ? m.data.senderDbPoints : []), ...m.data.points.slice(1)];
  return [el('h1', m.title), el('p', m.intro), ...sections, el('h2', m.data.title), el('p', m.data.intro), ...list('ul', data), el('p', m.data.cookies), more];
}

function legalNotices(): HTMLElement {
  const lang = getLang() === 'de' ? 'de' : 'en';
  const m = LEGAL_NOTICES[lang];
  const section = el('section');
  section.lang = lang;
  section.append(
    el('h2', m.adsTitle),
    el('p', m.ads1),
    el('p', m.ads2),
    el('p', m.adsIntro),
    ...list('ul', m.items),
    el('p', m.ads3),
    el('p', m.ads4),
    el('h2', m.lawTitle),
    ...[m.law1, m.law2, m.law3, m.law4].map((text) => el('p', text)),
  );
  return section;
}

function render(): void {
  applyPageTitle();
  const m = t().legal;
  const main = document.querySelector<HTMLElement>('#legal')!;
  if (main.dataset.page === 'help') {
    main.replaceChildren(...help());
    return;
  }
  if (main.dataset.page === 'privacy') {
    const texts = SENDER_DB_ENABLED ? [m.emailsWithSenderDb, ...m.privacySections.slice(1), m.senderDbSection] : m.privacySections;
    const sections = texts.flatMap(({ title, paragraphs }) => [el('h2', title), ...paragraphs.map((text) => el('p', text))]);
    main.replaceChildren(el('h1', m.privacyTitle), el('p', m.privacyIntro), el('h2', m.controllerTitle), contact(), ...sections, el('p', m.updated));
    return;
  }
  const current = document.querySelector<HTMLFormElement>('#contact');
  main.replaceChildren(
    el('h1', m.imprintTitle),
    el('p', m.imprintBasis),
    contact(),
    el('h2', m.contact.title),
    // A language change must not lose what was typed.
    contactForm(current ? new FormData(current) : null),
    el('h2', m.responsibleTitle),
    el('p', m.responsible(NAME)),
    legalNotices(),
  );
  if (!current) document.querySelector(location.hash || '#none')?.scrollIntoView();
}

useLanguagePage();
setupControls(render);
fixRootLinks();
render();
