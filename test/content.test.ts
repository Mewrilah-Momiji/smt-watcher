import { describe, expect, it } from 'vitest';
import { assess } from '../src/core/assessment';
import { extractLinks, findContentIssues, type MailContent, type MailContext } from '../src/core/content';
import { forReader, type Finding, type FindingCode } from '../src/core/findings';
import { buildReport } from '../src/core/headers';
import { readMail } from '../src/core/readMail';

const empty: MailContent = { subject: null, bodyText: null, bodyHtml: null, attachmentNames: [] };

function codes(content: Partial<MailContent>, name = '', domain: string | null = 'shop.example', context: Partial<MailContext> = {}): string[] {
  return findContentIssues(
    { ...empty, ...content },
    { fromName: name, fromDomain: domain, fromAddress: null, hasReplyHeaders: false, recipientAddresses: [], ...context },
  ).map((finding) => finding.code);
}

function finding(code: FindingCode): Finding {
  return { code, severity: 'note' };
}

describe('fraud involving branded actions and offers', () => {
  it.each([
    ['BahnBonus', 'BahnBonus-Punkte verfallen bald.', 'Punkte einlösen', 'konto.bahn.de'],
    ['DHL', 'DHL Sendungsverfolgung. Bitte bestätigen Sie die Zahlung (2,99 €).', 'Weiter zur Bestätigung', 'www.dhl.de'],
    ['N26', 'N 26 – Bitte überprüfen Sie Ihre Identität.', 'Zum Kundenportal', 'app.n26.com'],
    ['Easybank', 'Letzter Aufruf für Ihr Easybank-Konto: Zwei-Faktor-Authentifizierung.', '2FA jetzt aktivieren', 'www.easybank.de'],
  ])('checks the %s action independently of footer links and signatures', (brand, bodyText, action, own) => {
    const check = (host: string, footer: string) => findContentIssues({
      ...empty, bodyText,
      bodyHtml: `<a href="https://${host}/"><span>${action}</span></a><a href="https://${footer}/">Kontakt</a>`,
    }, {
      fromName: '', fromDomain: own, fromAddress: null, hasReplyHeaders: false, signedBySender: true, recipientAddresses: [],
    });
    const host = own + '.example';
    const findings = check(host, own);
    expect(findings).toContainEqual({ code: 'external-brand-action', severity: 'warning', params: { brand, action, host } });
    expect(assess(findings)).toMatchObject({ level: 'many-signs', phishingSigns: true });
    expect(check(own, host).map(f => f.code)).not.toContain('external-brand-action');
  });

  it.each([
    'Punkte einlösen',
    'Punkte einlösen →',
    'Punkte einlösen!',
    '<img src="cid:test" alt="Punkte einlösen">',
    'Prämie auswählen',
    '» <b>Punkte</b>&nbsp;ein<span>l&ouml;sen</span> &rarr;',
    'Pun&#x200B;kte<br>einl&#246;sen &#8594;',
    '<img data-alt="Kontakt" alt="Jetzt Pr&auml;mie ausw&auml;hlen!" src="cid:test">',
  ])('checks the actual BahnBonus button in an EML with %s', async (button) => {
    const source = [
      'From: Kundenservice <service@info.example>', 'To: reader@inbox.example',
      'Message-ID: <001@info.example>', 'Subject: BahnBonus-Punkte verfallen bald',
      'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '',
      `<a href="https://mail.example/">${button}</a><a href="https://www.bahn.de/">Impressum</a>`,
    ].join('\r\n');
    const report = await readMail('sample.eml', new TextEncoder().encode(source).buffer);
    expect(report.findings).toContainEqual(expect.objectContaining({
      code: 'external-brand-action', params: expect.objectContaining({ brand: 'BahnBonus', host: 'mail.example' }),
    }));
    expect(assess(report.findings)).toMatchObject({ level: 'many-signs', phishingSigns: true });
  });

  it.each([
    ['DHL Zustellung: Nachzahlung 2,99 &euro;', 'Zur Zahlung &raquo;', 'my.dhl.de'],
    ['N26: Bitte verifizieren Sie Ihre Identität.', 'Meine Identität jetzt verifizieren!', 'app.n26.com'],
    ['Easybank: Zwei-Faktor-Authentifizierung', '« 2FA einrichten »', 'login.easybank.at'],
  ])('keeps brand context and destination checks for %s', (bodyText, button, own) => {
    const html = (host: string) => `<a href="//${host}/">${button}</a>`;
    expect(codes({ bodyText, bodyHtml: html(own + '.example') })).toContain('external-brand-action');
    expect(codes({ bodyText, bodyHtml: html(own) })).not.toContain('external-brand-action');
    expect(codes({ bodyText: 'Unsere Angebote', bodyHtml: html('shop.example') })).not.toContain('external-brand-action');
  });

  it('uses the accessible name of an otherwise unlabelled action', () => {
    expect(codes({ subject: 'Ihr BahnBonus-Guthaben verfällt',
      bodyHtml: '<a href="https://other.example" aria-label="Punkte sichern →"><img src="cid:x"></a>',
    })).toContain('external-brand-action');
  });

  it.each([
    '<a href="https://other.example" aria-label="Punkte einlösen">Kontakt</a>',
    '<a href="https://other.example"><img alt="Punkte einlösen">Impressum</a>',
    '<a href="https://other.example">So kannst du Punkte einlösen!</a>',
    '<a href="https://other.example">Jetzt klicken</a>',
    '<a href="https://other.example"><img data-alt="Punkte einlösen"></a>',
    '<a title=" href=https://other.example " href="https://bahn.de">Punkte einlösen!</a>',
    '<a href="https://bahn.de" href="https://other.example">Punkte einlösen!</a>',
    '<!-- <a href="https://other.example">Punkte einlösen</a> -->',
    '<a href="mailto:test@example.org">Punkte einlösen</a>',
  ])('avoids a brand warning for %s', bodyHtml => {
    expect(codes({ subject: 'BahnBonus-Punkte verfallen', bodyHtml })).not.toContain('external-brand-action');
  });

  it.each(['Jetzt bezahlen', 'Zur Zahlung →', 'Zahlung abschließen!'])('does not treat a DHL shipping option and %s as a delivery scam', button => {
    expect(codes({ bodyText: 'Zustellung per DHL. Ausstehende Zahlung 25,00 EUR.',
      bodyHtml: `<a href="https://shop.example/">${button}</a>` })).not.toContain('external-brand-action');
  });

  it('recognises a redelivery request with an image button', () => {
    expect(codes({ bodyText: 'DHL Sendungsverfolgung. Bitte bestätigen Sie die Zahlung (2,99 €) für die erneute Zustellung.',
      bodyHtml: '<a href="https://other.example/"><img alt="Weiter zur Best&auml;tigung →"></a>' }))
      .toContain('external-brand-action');
  });

  it('recognizes EUR after a large promised donation but not a small donation', () => {
    const donation = (amount: string) => codes({ bodyText: `Persönliche Spende in Höhe von ${amount} EUR` });
    expect(donation('1.650.000,00')).toContain('windfall-promise');
    expect(donation('25,00')).not.toContain('windfall-promise');
  });

  it('requires a vehicle inventory, a request to make contact and supporting context', () => {
    const subject = 'Aktualisierter Fahrzeugbestand';
    const contact = 'Bei Interesse wenden Sie sich bitte an uns.';
    const inventory = 'Fahrzeuge verschiedener Klassen und Baujahre mit Zustandsbewertungen.';
    for (const context of [inventory, 'Rechtsanwalt', 'Insolvenzverwalter']) {
      expect(codes({ subject, bodyText: contact + ' ' + context })).toContain('vehicle-catalogue');
    }
    expect(codes({ subject, bodyText: contact })).not.toContain('vehicle-catalogue');
    expect(codes({ subject, bodyText: inventory })).not.toContain('vehicle-catalogue');
    expect(codes({ bodyText: contact + ' Rechtsanwalt' })).not.toContain('vehicle-catalogue');
  });
});

describe('dating promotions', () => {
  const bodyText = 'Neue Kontakte gesucht? Du kannst BeispielTreff kennenlernen.';
  const offer = '<a href="https://ads.example/">BeispielTreff entdecken</a>';
  const unsubscribe = '<a href="https://ads.example/leave">E-Mail-Empfang abmelden</a>';
  const content = { bodyText, bodyHtml: offer + unsubscribe };
  const context = { fromName: '', fromDomain: 'gmail.com', fromAddress: null, hasReplyHeaders: false,
    recipientAddresses: [], signedBySender: true };

  it('flags the pattern as spam without inferring phishing', () => {
    const findings = findContentIssues({ ...empty, ...content }, context);
    expect(findings).toContainEqual({ code: 'dating-promotion', severity: 'warning',
      params: { service: 'BeispielTreff', sender: 'gmail.com', host: 'ads.example' } });
    expect(assess(findings)).toMatchObject({ level: 'many-signs', phishingSigns: false });
  });

  it('leaves replies, mailing lists and service newsletters alone', () => {
    for (const change of [{ hasReplyHeaders: true }, { isList: true }, { fromDomain: 'beispieltreff.example' }]) {
      expect(findContentIssues({ ...empty, ...content }, { ...context, ...change }).map(f => f.code))
        .not.toContain('dating-promotion');
    }
  });

  it('flags flirt buttons that all lead to one unrelated site', () => {
    const button = '<a href="https://ads.example/a">Chatte jetzt</a>';
    const flirt = { subject: 'Eine neue Bekanntschaft', bodyText: 'Triff andere Mitglieder.', bodyHtml: button + '<a href="https://ads.example/b"><img src="x"></a>' };
    const findings = findContentIssues({ ...empty, ...flirt }, context);
    expect(findings).toContainEqual({ code: 'dating-promotion', severity: 'warning',
      params: { service: 'Chatte jetzt', sender: 'gmail.com', host: 'ads.example', onlyButtons: 'yes' } });
    expect(assess(findings)).toMatchObject({ level: 'many-signs', phishingSigns: false });
    for (const [mail, domain] of [
      [flirt, 'dating.example'],
      [{ ...flirt, subject: 'Frage zu deiner Bestellung' }, 'gmail.com'],
      [{ ...flirt, bodyHtml: button + '<a href="https://other.example/">Seite</a>' }, 'gmail.com'],
      [{ ...flirt, bodyHtml: '<a href="https://ads.example/a">Fotos ansehen</a>' }, 'gmail.com'],
    ] as const) {
      expect(codes(mail, '', domain)).not.toContain('dating-promotion');
    }
    expect(findContentIssues({ ...empty, ...flirt }, { ...context, hasReplyHeaders: true }).map(f => f.code)).not.toContain('dating-promotion');
  });

  it('requires matching promotional text and two links on the same unrelated domain', () => {
    for (const change of [
      { bodyText: 'Neue Kontakte gesucht? AnderePlattform kennenlernen.' },
      { bodyHtml: offer },
      { bodyHtml: offer + unsubscribe.replace('ads.example', 'news.example') },
      { bodyHtml: content.bodyHtml.replaceAll('ads.example', 'www.beispiel-treff.example') },
    ]) {
      expect(codes({ ...content, ...change }, '', 'gmail.com')).not.toContain('dating-promotion');
    }
  });
});

describe('extractLinks', () => {
  it('reads href as a browser does', () => {
    const hosts = (html: string) => extractLinks(html, null).map((link) => link.host);
    expect(hosts('<a href=https://a.example/>x</a>')).toEqual(['a.example']);
    expect(hosts('<a data-href="https://shown.example/" href="https://a.example/">x</a>')).toEqual(['a.example']);
    expect(hosts('<a title="1 > 0" href="https://a.example/">x</a>')).toEqual(['a.example']);
    expect(hosts('<a href="javascript:void(0)">x</a>')).toEqual([]);
  });

  it('reads anchors and plain URLs', () => {
    expect(
      extractLinks('<a class="x" href="https://A.example/p?a=1&amp;b=2"><b>Text</b></a><a href="mailto:x@y.example">m</a>', 'See https://b.example/x.'),
    ).toEqual([
      { host: 'a.example', visibleText: 'Text' },
      { host: 'b.example', visibleText: null },
    ]);
  });

  it('survives broken URLs', () => {
    expect(extractLinks('<a href="https://">x</a>', 'http://[bad')).toEqual([]);
  });
});

describe('findContentIssues', () => {
  it('reports a link that shows another domain', () => {
    expect(codes({ bodyHtml: '<a href="https://evil.example/x">www.mybank.example</a>' })).toEqual(['link-text-mismatch']);
    const signed = findContentIssues({ subject: null, bodyText: null, bodyHtml: '<a href="https://evil.example/x">www.mybank.example</a>', attachmentNames: [] }, { fromName: '', fromDomain: null, fromAddress: null, hasReplyHeaders: false, recipientAddresses: [], signedBySender: true });
    expect(signed.map((entry) => entry.code)).toEqual(['link-text-signed-sender']);
  });

  it('accepts a link to the shown domain or its subdomain', () => {
    expect(codes({ bodyHtml: '<a href="https://news.mybank.example/x">https://www.mybank.example/</a>' })).toEqual([]);
  });

  it('ignores ordinary link text', () => {
    expect(codes({ bodyHtml: '<a href="https://evil.example/x">Hier klicken</a>' })).toEqual([]);
  });

  it('reports IP, disguised and shortened links', () => {
    expect(codes({ bodyText: 'http://192.0.2.7/login' })).toEqual(['link-ip-host']);
    expect(codes({ bodyText: 'https://xn--pypal-4ve.example/' })).toEqual(['link-punycode']);
    expect(codes({ bodyText: 'https://bit.ly/abc' })).toEqual(['link-shortener']);
  });

  it('does not count links to the own computer or private networks as IP links', () => {
    expect(codes({ bodyText: 'http://127.0.0.1:8080/manager http://192.168.1.10/ http://10.0.0.5/ http://172.20.0.1/' })).toEqual([]);
    expect(codes({ bodyText: 'http://172.32.0.1/login' })).toEqual(['link-ip-host']);
  });

  it('reports a brand name from a foreign domain only', () => {
    expect(codes({}, 'PayPal Service', 'mailer.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'PayPal Service', 'mail.paypal.de')).toEqual([]);
    expect(codes({}, 'Sparkasse Musterstadt', 'sparkasse-musterstadt.de')).toEqual([]);
    expect(codes({}, 'Apple Support', 'icloud.com')).toEqual([]);
  });

  it('knows AUTO1, Easybank, 7-Eleven and Office 2024 with their real domains', () => {
    for (const [name, foreign] of [['Autos1com GmbH', 'aktion-auto1.example'], ['AUTO1.com', 'mailer.example'], ['Easy-bank', 'mailer.example'],
      ['easybank Service', 'mailer.example'], ['7-Eleven', 'mailer.example'], ['セブン-イレブン', 'mailer.example'], ['OFFICE 2024', 'mailer.example']]) {
      expect(codes({}, name, foreign)).toContain('brand-impersonation');
    }
    for (const [name, own] of [['AUTO1.com', 'auto1.com'], ['AUTO1 Group', 'auto1-group.com'], ['AUTO1', 'autohero.com'], ['easybank', 'easybank.at'],
      ['easybank', 'mail.easybank.de'], ['7-Eleven', '7-eleven.com'], ['セブン-イレブン', 'sej.co.jp'], ['Microsoft Office 2024', 'microsoft.com']]) {
      expect(codes({}, name, own)).toEqual([]);
    }
    // Ordinary words close to the new names.
    expect(codes({}, 'Autohaus Muster', 'autohaus-muster.example')).toEqual([]);
    expect(codes({}, 'Office Team', 'firma.example')).toEqual([]);
  });

  it('knows the official Pokémon names, but leaves card shops alone', () => {
    for (const name of ['Send only.Pokemon Card Game Players', 'Pokémon Center', 'Pokémon Trainer Club', 'ポケモンカードゲーム プレイヤーズクラブ']) {
      expect(codes({}, name, 'mailer.example')).toContain('brand-impersonation');
    }
    for (const [name, own] of [['Pokémon Trainer Club', 'pokemon.com'], ['Pokémon Center', 'em.pokemoncenter.com'], ['The Pokémon Company', 'pokemon.co.jp'],
      ['ポケモンカードゲーム', 'pokemon-card.com'], ['ポケモンセンターオンライン', 'pokemoncenter-online.com'], ['Pokémon Karten Muster', 'kartenshop.example']]) {
      expect(codes({}, name, own)).toEqual([]);
    }
  });

  it('flags a logo loaded from an image search or Wikimedia', () => {
    const image = (src: string, domain = 'mailer.example', context = {}) => codes({ bodyHtml: `<p><img alt="a" src="${src}"></p>` }, 'Team', domain, context);
    const bing = 'https://tse2.mm.bing.net/th/id/OIP.abc?r=0&amp;pid=ImgDetMain';
    expect(image(bing)).toEqual(['borrowed-logo']);
    expect(image('https://encrypted-tbn0.gstatic.com/images?q=tbn:abc')).toEqual(['borrowed-logo']);
    expect(image('https://upload.wikimedia.org/wikipedia/commons/thumb/1/15/Shop_Logo.svg/960px-Shop_Logo.svg.png')).toEqual(['borrowed-logo']);
    expect(image('https://upload.wikimedia.org/wikipedia/commons/a/ab/Castle.jpg')).toEqual([]);
    expect(image('https://fonts.gstatic.com/logo.png')).toEqual([]);
    expect(image('https://cdn.mailer.example/logo.png')).toEqual([]);
    // Google Alerts and Bing show such previews themselves, and people paste them on mailing lists.
    expect(image('https://encrypted-tbn0.gstatic.com/images?q=tbn:abc', 'google.com')).toEqual([]);
    expect(image(bing, 'mailer.example', { isList: true })).toEqual([]);
  });

  it('does not accept a longer domain that only contains the brand, unless the brand has many own domains', () => {
    expect(codes({}, 'HELLWEG Baumarkt', 'hellweg-angebote.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'PayPal Service', 'paypal-secure.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'HELLWEG Baumarkt', 'hellweg.de')).toEqual([]);
    expect(codes({}, 'Volksbank Musterland', 'volksbank-musterland.de')).toEqual([]);
  });

  it('knows brands seen in phishing, also when sent from free mail', () => {
    expect(codes({}, 'SumUp', 'kursportal.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Stripe Compliance', 'gmail.com')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Stripe', 'stripe.com')).toEqual([]);
    expect(codes({}, 'UPS Kundenservice', 'classa.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'UPS', 'ups.com')).toEqual([]);
    expect(codes({}, 'Obi-Umfrageprämie verfügbar', 'stillen-und-tragen.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'OBI Markt', 'obi.de')).toEqual([]);
    expect(codes({}, 'Revolut Support', 'secure-mail.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Claude AI Billing', 'billing.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Anthropic', 'mail.anthropic.com')).toEqual([]);
    expect(codes({}, 'Claude Pro', 'claude.ai')).toEqual([]);
    // A first name alone is no brand.
    expect(codes({}, 'Claude Dupont', 'example.fr')).toEqual([]);
    expect(codes({}, 'Deutsche Bahn', 'bahn.de')).toEqual([]);
  });

  it('accepts a carrier named through a shop only if the shop signed and links lead to the carrier', () => {
    const signed = { signedBySender: true };
    const link = { bodyText: 'https://custcomm.dhl.de/a' };
    expect(codes(link, 'DHL Paket über Shop', 'mail.shop.example', signed)).toEqual([]);
    expect(codes(link, 'DHL Paket über Shop', 'mail.shop.example')).toEqual(['brand-impersonation']);
    expect(codes({ bodyText: 'https://other.example/a' }, 'DHL Paket über Shop', 'mail.shop.example', signed)).toEqual(['brand-impersonation']);
    expect(codes(link, 'DHL Paket', 'mail.shop.example', signed)).toEqual(['brand-impersonation']);
  });

  it('does not count a windfall with the notice licensed lotteries print', () => {
    const offer = 'Lotterie: 120.000 Euro zu gewinnen.';
    expect(codes({ bodyText: offer })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: `${offer} Glücksspiel kann süchtig machen.` })).toEqual([]);
  });

  it('accepts HTML attachments from a signed sender, but never programs', () => {
    const signed = { signedBySender: true };
    expect(codes({ attachmentNames: ['terms.html'] })).toEqual(['risky-attachment']);
    expect(codes({ attachmentNames: ['terms.html'] }, '', 'shop.example', signed)).toEqual([]);
    expect(codes({ attachmentNames: ['setup.exe'] }, '', 'shop.example', signed)).toEqual(['risky-attachment']);
  });

  it('accepts padding characters in the text only from a signed brand domain, but never in the name', () => {
    const padded = { bodyText: 'G‌m b‌H H‌R B‌1' };
    expect(codes(padded, '', 'mailer.example', { signedBySender: true })).toEqual(['hidden-characters']);
    expect(codes(padded, '', 'ebay.com', { signedBySender: true })).toEqual([]);
    expect(codes(padded, '', 'ebay.com')).toEqual(['hidden-characters']);
    expect(codes({}, 'P​a​y', 'ebay.com', { signedBySender: true })).toEqual(['hidden-characters']);
  });

  it('allows soft hyphens in a subject, but not in a name', () => {
    expect(codes({ subject: 'Deut­sche Rente' })).toEqual([]);
    expect(codes({}, 'Con­sors')).toEqual(['hidden-characters']);
  });

  it('counts a request for login details, not a mention of them', () => {
    const link = 'https://a.example/';
    expect(codes({ bodyText: `Geben Sie Ihre Zugangsdaten niemals weiter. ${link}` })).toEqual([]);
    expect(codes({ bodyText: `Bitte Zugangsdaten bestätigen: ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Bitte überprüfen Sie Ihre Anmeldedaten: ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Bitte bestätigen Sie Ihre Daten bis zum 8. November. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Daten jetzt bestätigen ${link}` })).toEqual(['credential-request']);
    // A request to check data that were sent along, as legitimate emails make it, does not count.
    expect(codes({ bodyText: `Wir bitten Sie, Ihre Daten zu überprüfen. ${link}` })).toEqual([]);
  });

  it('counts a declined payment that asks to update billing', () => {
    const link = 'https://a.example/';
    expect(codes({ bodyText: `Your Payment Was Declined. Update Billing ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Your subscription payment has FAILED more than 3 times. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Ihre Zahlung wurde abgelehnt. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: 'Your Payment Was Declined.' })).toEqual([]);
  });

  it('counts a fake storage alert with a link', () => {
    const link = 'https://a.example/';
    expect(codes({ bodyText: `Cloud Services Disabled. Your storage limit has been reached. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Please upgrade your storage plan today. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Your storage is full. You have run out of space. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Syncing disabled: Capacity exceeded. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Ihr Speicher ist fast voll. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Ihr Speicherplatz ist voll. ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `ストレージプランの更新失敗によるデータ消失のご注意 ${link}` })).toEqual(['foreign-script', 'credential-request']);
    // Without a link it is only a statement.
    expect(codes({ bodyText: 'Your storage limit has been reached.' })).toEqual([]);
  });

  it('accepts a link to the same name on another ending, but not another name', () => {
    expect(codes({ bodyHtml: '<a href="https://www.dpd.com/x">dpd.de</a>' })).toEqual([]);
    expect(codes({ bodyHtml: '<a href="https://www.dpd-post.com/x">dpd.de</a>' })).toEqual(['link-text-mismatch']);
  });

  it('accepts a shop name and numbered address only from a platform that signed', () => {
    const shop = { fromAddress: 'store+1234567890@t.shopifyemail.com' };
    expect(codes({}, 'musterhome.de', 't.shopifyemail.com', { ...shop, signedBySender: true })).toEqual([]);
    expect(codes({}, 'musterhome.de', 't.shopifyemail.com', shop)).toEqual(['bulk-sender-address', 'display-name-domain']);
    expect(codes({}, 'musterhome.de', 'mailer.example', { ...shop, signedBySender: true })).toEqual(['bulk-sender-address', 'display-name-domain']);
  });

  it('ends an address at a typographic quote', () => {
    expect(extractLinks(null, 'Links beginnen mit „https://www.amazon.de“.')).toEqual([{ host: 'www.amazon.de', visibleText: null }]);
    expect(codes({ bodyText: 'Links beginnen mit „https://www.amazon.de“.' })).toEqual([]);
  });

  it('reports disguised letters from five on', () => {
    expect(codes({ bodyText: 'Was über 𝕁𝕒𝕦𝕔𝕙 bekannt ist' })).toEqual(['styled-letters']);
    expect(codes({ bodyText: 'Die Formel 𝑥 + 𝑦' })).toEqual([]);
  });

  it('reports words in phonetic small capitals, but not phonetic spelling', () => {
    expect(codes({ bodyText: 'Ihr ʀᴀʙᴀᴛᴛ wartet' })).toEqual(['styled-letters']);
    expect(codes({ bodyText: 'linguistics /lɪŋˈɡwɪstɪks/, minimum /ˈmɪnɪməm/, visibility /ˌvɪzɪˈbɪlɪti/' })).toEqual([]);
  });

  it('reports a link that passes the reader on to free hosting', () => {
    const link = (url: string) => codes({ bodyHtml: `<a href="${url}">Weiter</a>` });
    expect(link('https://ads.example/click?id=1&amp;ds_dest_url=//name-1.web.app?x=1')).toEqual(['link-public-host']);
    expect(link('https://ads.example/click?to=https%3A%2F%2Fname-1.pages.dev%2F')).toEqual(['link-public-host']);
    expect(link('https://ads.example/click?to=https%3A%2F%2Fshop.example%2F')).toEqual([]);
    expect(link('https://ads.example/click?utm_source=name-1.web.app')).toEqual([]);
    expect(link('https://accounts.google.com/signin?continue=https://docs.google.com/x')).toEqual([]);
    expect(link('https://ads.example/click?to=%E0%A4%A')).toEqual([]);
  });

  it('reports a garbled sender name, but not umlauts', () => {
    expect(codes({}, 'BestÃ¤tigungs E-Mail')).toEqual(['garbled-sender-name']);
    expect(codes({}, 'Bestätigungs E-Mail')).toEqual([]);
  });

  it('knows public file hosts without a region', () => {
    expect(codes({ bodyText: 'https://abc.s3.amazonaws.com/x' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://abc.s3.eu-west-1.amazonaws.com/x' })).toEqual(['link-public-host']);
  });

  it('reports an unfilled placeholder in the name or subject only', () => {
    expect(codes({}, '[first_name]')).toEqual(['unfilled-placeholder']);
    expect(codes({ subject: 'Hallo {{firstname}}' })).toEqual(['unfilled-placeholder']);
    expect(codes({ bodyText: 'Hallo [name]' })).toEqual([]);
    expect(codes({}, 'Name GmbH')).toEqual([]);
  });

  it('counts a request to change payment or account details', () => {
    const link = 'https://a.example/';
    expect(codes({ bodyText: `Please update your information: ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Bitte überprüfen Sie Ihre Kontodaten: ${link}` })).toEqual(['credential-request']);
    expect(codes({ bodyText: `Ihre Kontodaten sind bei uns sicher. ${link}` })).toEqual([]);
  });

  it('drops the fraud warning for a signed account notice that links to the sender itself', () => {
    const notice = (bodyText: string, domain: string, signedBySender: boolean) => assess(findContentIssues(
      { ...empty, bodyText },
      { fromName: '', fromDomain: domain, fromAddress: null, hasReplyHeaders: false, recipientAddresses: [], signedBySender },
    ));
    const text = 'Please confirm your account: ';
    expect(notice(`${text}https://www.firma.example/login`, 'mail.firma.example', true)).toMatchObject({ level: 'some-signs', phishingSigns: false });
    expect(notice(`${text}https://firma-shop.example/login`, 'firma.example', true).phishingSigns).toBe(false);
    expect(notice(`${text}https://login.other.example/`, 'firma.example', true).phishingSigns).toBe(true);
    expect(notice(`${text}https://www.firma.example/login`, 'firma.example', false).phishingSigns).toBe(true);
    // Too short a name to count as the same.
    expect(notice(`${text}https://abcshop.example/`, 'abc.example', true).phishingSigns).toBe(true);
    // Another weighted sign keeps the warning.
    const withOther = assess([{ code: 'credential-request', severity: 'note', params: { signedOwnLink: 'yes' } }, finding('link-shortener')]);
    expect(withOther.phishingSigns).toBe(true);
  });

  it('puts a numbered bulk address at the top level, without a fraud warning', () => {
    const assessment = assess(findContentIssues(empty, { fromName: '', fromDomain: 'shop.example', fromAddress: 'perfekt1790166875@shop.example', hasReplyHeaders: false, recipientAddresses: [] }));
    expect(assessment.level).toBe('many-signs');
    expect(assessment.phishingSigns).toBe(false);
  });

  it('does not take a numbered title for a domain', () => {
    expect(extractLinks('<a href="https://www.ebay.de/x">2.Set Memory</a>', null)).toEqual([{ host: 'www.ebay.de', visibleText: '2.Set Memory' }]);
    expect(codes({ bodyHtml: '<a href="https://www.ebay.de/x">2.Set Memory</a>' })).toEqual([]);
    expect(codes({ bodyHtml: '<a href="https://evil.example/x">bank.example</a>' })).toEqual(['link-text-mismatch']);
  });

  it('does not match a brand inside another word', () => {
    expect(codes({}, 'Pineapple Shop', 'pineapple.example')).toEqual([]);
    expect(codes({}, 'Applewood', 'shop.example')).toEqual([]);
  });

  it('reports account wording only together with a link', () => {
    expect(codes({ bodyText: 'Ihr Konto wird gesperrt.' })).toEqual([]);
    expect(codes({ bodyText: 'Ihr Konto wird gesperrt: https://a.example/' })).toEqual(['credential-request']);
  });

  it('reports risky attachments regardless of case', () => {
    expect(codes({ attachmentNames: ['Rechnung.PDF'] })).toEqual([]);
    expect(codes({ attachmentNames: ['Rechnung.pdf.EXE'] })).toEqual(['risky-attachment']);
    expect(codes({ attachmentNames: ['login.html'] })).toEqual(['risky-attachment']);
  });
});

describe('patterns found in real spam', () => {
  it('reports invisible characters inside words but not newsletter padding', () => {
    expect(codes({ subject: 'Hinw‏weis: Verifizi‏erung' })).toEqual(['hidden-characters']);
    expect(codes({}, 'Mus­ter­shop')).toEqual(['hidden-characters']);
    expect(codes({ bodyText: 'Ne​ue Na​chricht vo​n uns' })).toEqual(['hidden-characters']);
    expect(codes({ bodyText: `${'Ein langer gewöhnlicher Absatz ohne Besonderheiten. '.repeat(20)}a‌b c‌d e‌f` })).toEqual([]);
    expect(codes({ subject: 'Hallo‪ Welt‬' })).toEqual([]);
    expect(codes({ bodyText: 'Angebot ‌ ‌ ‌ ‌ Hallo' })).toEqual([]);
    expect(codes({ bodyText: 'Auto­matische Tren­nung im Text von Web­seiten' })).toEqual([]);
  });

  it('reports reversed text direction in the sender name', () => {
    expect(codes({}, '‮nozamA‬')).toEqual(['hidden-characters']);
  });

  it('sees brands through invisible characters and in Japanese', () => {
    expect(codes({}, 'Con­sorsb­ank AG', 'hotmail.com')).toContain('brand-impersonation');
    expect(codes({}, '楽天ペイ アカウント管理チーム', 'spielportal.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'LiDL', 'muster-schuhe.shop')).toEqual(['risky-tld', 'brand-impersonation']);
    expect(codes({}, 'iCloud', 'icloud.com')).toEqual([]);
    expect(codes({}, 'ANA公式', 'mileage-club.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'ANA公式', 'ana.co.jp')).toEqual([]);
    // A first name alone is no brand.
    expect(codes({}, 'Ana Müller', 'example.de')).toEqual([]);
    expect(codes({}, 'MIGROS Angebote', 'lesarchivesduspectacle.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Migros', 'migros.ch')).toEqual([]);
    expect(codes({}, 'Migros Bank', 'migrosbank.ch')).toEqual([]);
  });

  it('reports a domain in the display name that differs from the sender', () => {
    expect(codes({}, 'Geschäftsstelle | muster-treuhand.de', 'treuhand-muster.example')).toEqual(['display-name-domain']);
    expect(codes({}, 'musterladen.de | Rabatt', 'musterladen.de')).toEqual([]);
  });

  it('reports a reply without a conversation', () => {
    expect(codes({ subject: 'AW: Rabatt' })).toEqual(['fake-reply']);
    expect(codes({ subject: 'AW: Rabatt' }, '', 'shop.example', { hasReplyHeaders: true })).toEqual([]);
    expect(codes({ subject: 'Awesome: Rabatt' })).toEqual([]);
  });

  it('reports the recipient address in the subject', () => {
    expect(codes({ subject: 'Angebot – Me@Example.org' }, '', 'shop.example', { recipientAddresses: ['me@example.org'] })).toEqual(['address-in-subject']);
  });

  it('reports a greeting with the recipient address instead of a name', () => {
    const me = { recipientAddresses: ['me@example.org'] };
    expect(codes({ bodyText: 'Dear me@example.org, your mailbox is full.' }, '', 'shop.example', me)).toEqual(['address-greeting']);
    expect(codes({ bodyText: 'Hallo me@example.org,\nbitte bestätigen.' }, '', 'shop.example', me)).toEqual(['address-greeting']);
    expect(codes({ bodyText: 'Hallo Max, deine Adresse me@example.org ist hinterlegt.' }, '', 'shop.example', me)).toEqual([]);
    expect(codes({ bodyText: 'Dear me@example.org' })).toEqual([]);
  });

  it('reports the recipient domain name in the name of a sender from another domain', () => {
    const me = { recipientAddresses: ['jo@monkey.example'] };
    expect(codes({}, 'Monkey IT Helpdesk', 'other.example', me)).toEqual(['recipient-org-in-name', 'role-name-external']);
    expect(codes({}, 'HR Department-Monkey', 'other.example', me)).toEqual(['recipient-org-in-name', 'role-name-external']);
    expect(codes({}, 'Monkey IT Helpdesk', 'monkey.example', me)).toEqual([]);
    expect(codes({}, 'Monkeybusiness Shop', 'other.example', me)).toEqual([]);
    // Names shorter than four letters are common words, and a provider may write from its main domain.
    expect(codes({}, 'GMX Team', 'other.example', { recipientAddresses: ['jo@gmx.example'] })).toEqual([]);
    expect(codes({}, 'T-Online Kundenservice', 'telekom.de', { recipientAddresses: ['erika.mustermann.test@t-online.de'] })).toEqual([]);
  });

  it('reports links to free hosting found in phishing, including IPFS gateways', () => {
    expect(codes({ bodyText: 'https://login-check.vercel.app/x' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://ipfs.io/ipfs/bafy123/index.html' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://abc.flk-ipfs.xyz/page' })).toEqual(['link-public-host', 'risky-tld']);
    expect(codes({ bodyText: 'https://zipfsoft.example/page' })).toEqual([]);
  });

  it('reports words that mix Latin with Cyrillic or Greek look-alikes', () => {
    // "MetaMask" with Cyrillic е and а, "part" and "secure" with Cyrillic а and е.
    expect(codes({}, 'MеtаMask Team', 'wellness.example')).toContain('mixed-script-words');
    expect(codes({ bodyText: 'As pаrt of our sеcure process, confirm now.' })).toEqual(['mixed-script-words']);
    expect(codes({ bodyText: 'Only one pаrt is odd here.' })).toEqual([]);
    expect(codes({ bodyText: 'Привет, это обычный текст. Hello, plain text.' })).not.toContain('mixed-script-words');
  });

  it('reports cheap top-level domains of the sender or a link as a weak sign', () => {
    expect(codes({}, 'Shop', 'deals.bond')).toEqual(['risky-tld']);
    expect(codes({ bodyText: 'https://login.example.vip/x' })).toEqual(['risky-tld']);
    expect(codes({ bodyText: 'https://www.example.de/x' })).toEqual([]);
  });

  it('reports a role name from a domain other than the recipient\'s, unless a brand signs', () => {
    const me = { recipientAddresses: ['jo@firma.example'] };
    expect(codes({}, 'IT Helpdesk', 'other.example', me)).toEqual(['role-name-external']);
    expect(codes({}, 'Webmail Administrator', 'other.example', me)).toEqual(['role-name-external']);
    expect(codes({}, 'IT Helpdesk', 'firma.example', me)).toEqual([]);
    expect(codes({}, 'Microsoft account team', 'accountprotection.microsoft.com', { ...me, signedBySender: true })).toEqual([]);
    expect(codes({}, 'Systemhaus Müller', 'other.example', me)).toEqual([]);
  });

  it('reports crypto wallets and Firebase hosting imitated in phishing', () => {
    expect(codes({}, 'Trezor Support', 'altos.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'MetaMask', 'consensys.io')).toEqual([]);
    expect(codes({ bodyText: 'https://wallet-sync.firebaseapp.com/x' })).toEqual(['link-public-host']);
  });

  it('reports English brands imitated in phishing', () => {
    expect(codes({}, 'DocuSign via Monkey', 'meltasventures.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Geek Squad Billing', 'shop.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Geek Squad', 'bestbuy.com')).toEqual([]);
    expect(codes({}, 'DocuSign', 'docusign.net')).toEqual([]);
  });

  it('reports generated sender addresses', () => {
    expect(codes({}, '', 'shop.example', { fromAddress: 'perfekt1791193663@shop.example' })).toEqual(['bulk-sender-address']);
    expect(codes({}, '', 'shop.example', { fromAddress: 'null@shop.example' })).toEqual(['bulk-sender-address']);
    expect(codes({}, '', 'shop.example', { fromAddress: 'info2024@shop.example' })).toEqual([]);
  });

  it('reports a sender domain of six or more letters without a vowel', () => {
    expect(codes({}, 'Ratgeber', 'qthshtjc.com')).toEqual(['random-sender-domain']);
    expect(codes({}, 'Ratgeber', 'news.qthshtjc.com')).toEqual(['random-sender-domain']);
    expect(codes({}, 'Ratgeber', 'rhythm.example')).toEqual([]);
    expect(codes({}, 'Ratgeber', 'bmw.de')).toEqual([]);
    expect(codes({}, 'Ratgeber', 'xyz123.example')).toEqual([]);
  });

  it('reports public hosting and shortener subdomains', () => {
    expect(codes({ bodyText: 'https://abc.storage.googleapis.com/x' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://bucket.s3.eu-central-1.amazonaws.com/x' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://s3-eu-west-1.amazonaws.com/img.png' })).toEqual([]);
    expect(codes({ bodyText: 'https://search.app.goo.gl/x' })).toEqual(['link-shortener']);
    expect(findContentIssues({ subject: null, bodyText: 'https://bit.ly/abc', bodyHtml: null, attachmentNames: [] }, { fromName: '', fromDomain: null, fromAddress: null, hasReplyHeaders: false, recipientAddresses: [] })[0].severity).toBe('warning');
  });

  it('weighs a hosted web page more when every link leads to public hosting', () => {
    const level = (bodyHtml: string) => {
      const findings = findContentIssues({ ...empty, bodyHtml }, { fromName: '', fromDomain: 'shop.example', fromAddress: null, hasReplyHeaders: false, recipientAddresses: [] });
      return assess(findings).level;
    };
    expect(extractLinks('<a href="https://storage.googleapis.com/b/offer.html#x">x</a>', null)).toEqual([{ host: 'storage.googleapis.com', visibleText: 'x', page: true }]);
    expect(level('<a href="https://storage.googleapis.com/b/offer.html">Open</a>')).toBe('many-signs');
    expect(level('<a href="https://storage.googleapis.com/b/offer.html">Open</a> <a href="https://storage.googleapis.com/b/unsubscribe.html">Stop</a>')).toBe('many-signs');
    // A page on public hosting next to the sender's own site, or a shared document that is no uploaded page, stays at some signs.
    expect(level('<a href="https://storage.googleapis.com/b/offer.html">Open</a> <a href="https://shop.example/">Shop</a>')).toBe('some-signs');
    expect(level('<a href="https://docs.google.com/document/d/abc/edit">Agenda</a>')).toBe('some-signs');
  });

  it('weighs a link to unsubscribe more when it leads to file storage', () => {
    const result = (bodyHtml: string) => {
      const findings = findContentIssues({ ...empty, bodyHtml }, { fromName: '', fromDomain: 'shop.example', fromAddress: null, hasReplyHeaders: false, recipientAddresses: [] });
      return { level: assess(findings).level, host: findings.find((finding) => finding.code === 'link-public-host')?.params?.host };
    };
    const shop = '<a href="https://shop.example/">Shop</a> ';
    expect(result(`${shop}<a href="https://storage.googleapis.com/unsubgift/lis">hier</a>`)).toEqual({ level: 'many-signs', host: 'storage.googleapis.com' });
    expect(result(`${shop}<a href="https://name.web.app/">Angebot</a> <a href="https://b.s3.amazonaws.com/x">Vom Newsletter abmelden</a>`)).toEqual({ level: 'many-signs', host: 'b.s3.amazonaws.com' });
    // Other files there, hosting that runs code, and the sender's own page stay as they were.
    expect(result(`${shop}<a href="https://storage.googleapis.com/b/plan.pdf">Plan</a>`).level).toBe('some-signs');
    expect(result(`${shop}<a href="https://name.workers.dev/unsubscribe">Abmelden</a>`).level).toBe('some-signs');
    expect(result(`${shop}<a href="https://shop.example/unsubscribe">Abmelden</a>`).level).toBe('no-signs');
  });

  it('treats a coded Google redirect like a short link', () => {
    expect(codes({ bodyText: 'https://www.google.com/goto?url=CAESUQHEIkXXCJkccq31' })).toEqual(['link-shortener']);
    expect(codes({ bodyText: 'https://www.google.com/search?q=goto' })).toEqual([]);
    expect(codes({ bodyText: 'https://google.example/goto?url=CAES' })).toEqual([]);
  });

  it('reports a request to allow an app from an unknown source, but not a warning against it', () => {
    const link = ' https://shop.example/app';
    expect(codes({ bodyText: `Bitte Installation aus „unbekannten Quellen“ zulassen.${link}` })).toEqual(['app-sideload']);
    expect(codes({ bodyText: `Allow installs from unknown sources, then open the file.${link}` })).toEqual(['app-sideload']);
    expect(codes({ bodyText: `Never allow apps from unknown sources.${link}` })).toEqual([]);
    expect(codes({ bodyText: `Installieren Sie keine Apps aus unbekannten Quellen und lassen Sie dies nicht zu.${link}` })).toEqual([]);
    expect(codes({ bodyText: `画面の案内に従って「不明なアプリのインストール」を許可し、インストールを完了してください。${link}` })).toContain('app-sideload');
    expect(codes({ bodyText: `「不明なアプリのインストール」を許可しないでください。${link}` })).not.toContain('app-sideload');
    expect(codes({}, '711オンラインストア', 'shop.example')).toEqual(['brand-impersonation']);
  });

  it('reports text mostly in another script', () => {
    expect(codes({ bodyText: 'お支払い情報の確認が取れません Apple' })).toEqual(['foreign-script']);
    expect(codes({ bodyText: 'Ein deutscher Text mit einem Wort: 東京' })).toEqual([]);
  });

  it('does not count Cyrillic as foreign for Bulgarian readers', () => {
    const findings = (bodyText: string) => findContentIssues({ subject: null, bodyText, bodyHtml: null, attachmentNames: [] }, { fromName: '', fromDomain: null, fromAddress: null, hasReplyHeaders: false, recipientAddresses: [] });
    const bulgarian = findings('Здравейте, изпращаме ви фактурата за месец октомври.');
    expect(bulgarian.map((finding) => finding.params)).toEqual([{ script: 'cyrillic' }]);
    expect(forReader(bulgarian, 'bg')).toEqual([]);
    expect(forReader(bulgarian, 'de')).toEqual(bulgarian);
    const japanese = findings('お支払い情報の確認が取れません');
    expect(forReader(japanese, 'bg')).toEqual(japanese);
  });

  it('reports promised money only with a large amount', () => {
    expect(codes({ bodyText: 'Sie sind Begünstigter einer Spende in Höhe von 1.200.000,00 €' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'Sie wurden als Empfänger einer Spende in Höhe von 500.000 US-Dollar ausgewählt.' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'You are the beneficiary of an inheritance of 2,500,000 $' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'The lottery prize due to you is €3,540,225.33.' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'Your inheritance of USD 2,500,000.00 is waiting.' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'Der Nachlass beträgt 10 %.' })).toEqual([]);
  });

  it('reports a gift that only needs the shipping paid', () => {
    expect(codes({ bodyText: 'Eine Person hat Ihnen ein Produkt als Geschenk bestellt. Bitte zahlen Sie die Versandkosten.' })).toEqual(['gift-shipping-fee']);
    expect(codes({ bodyText: 'Ein Geschenk für Sie: versandkostenfrei ab 50 €.' })).toEqual([]);
    expect(codes({ bodyText: 'Jemand hat Ihnen ein Produkt als Geschenk bestellt.' })).toEqual([]);
    expect(codes({ bodyText: 'A friend has sent you a gift. Please pay the shipping fee to receive it.' })).toEqual(['gift-shipping-fee']);
    expect(codes({ bodyText: 'Someone ordered this for you as a gift. Pay the delivery fee to release the parcel.' })).toEqual(['gift-shipping-fee']);
    expect(codes({ bodyText: 'The perfect gift for you: shipping costs are free over 50 $.' })).toEqual([]);
    expect(codes({ bodyText: 'Gift cards ship free. No shipping costs.' })).toEqual([]);
    expect(assess([finding('gift-shipping-fee')])).toMatchObject({ level: 'many-signs', phishingSigns: true });
  });

  it('reports text pushed far below the message', () => {
    expect(codes({ bodyHtml: '<p>Hallo</p><div style="padding-top:2000px;">Filler</div>' })).toEqual(['hidden-filler-text']);
    expect(codes({ bodyHtml: '<div style="padding-top: 20px;">Hallo</div>' })).toEqual([]);
  });

  it('reports a hidden block of random text', () => {
    const run = 'aB3dE5gH7j'.repeat(40);
    const filler = [run, 'someone@example.org', run, run].join('\r\n');
    expect(codes({ bodyHtml: `<div style="display:none">\r\n\r\n${filler}</div><html><p>Hallo</p></html>` })).toEqual(['hidden-filler-text']);
    expect(codes({ bodyHtml: `<DIV class='a' STYLE='color:red; font-size: 0px'><div>${run}</div>${run}<br>${run}</DIV>` })).toEqual(['hidden-filler-text']);
    // Too short, visible, only in an attribute or after the hidden block.
    expect(codes({ bodyHtml: `<div style="display:none">${run}</div>` })).toEqual([]);
    expect(codes({ bodyHtml: `<div style="font-size:0.9em">${filler}</div>` })).toEqual([]);
    expect(codes({ bodyHtml: `<div style="display:none"><img alt="${run} ${run} ${run}"></div>` })).toEqual([]);
    expect(codes({ bodyHtml: `<div style="display:none"><div>a</div></div><p>${filler}</p>` })).toEqual([]);
    // Hidden words, as in a second version for phones, and encoded data.
    expect(codes({ bodyHtml: `<div style="display:none">${'Unser Angebot 2026 '.repeat(100)}</div>` })).toEqual([]);
    expect(codes({ bodyHtml: `<div style="display:none">${`${run}+/`.repeat(4)}</div>` })).toEqual([]);
  });

  it('weighs hidden random text more than text far below', () => {
    expect(assess([{ ...finding('hidden-filler-text'), params: { randomText: 'yes' } }]).level).toBe('many-signs');
    expect(assess([finding('hidden-filler-text')]).level).toBe('some-signs');
  });

  it('reads crafted HTML for hidden text in reasonable time', () => {
    const start = performance.now();
    for (const part of ['<p ', '<div style="display:none">', '<div style="', '<!--', 'aB3']) codes({ bodyHtml: part.repeat(500_000 / part.length) });
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('reports insolvency offers', () => {
    expect(codes({ bodyText: 'Waren aus laufenden Insolvenzverfahren' })).toEqual(['liquidation-offer']);
    expect(codes({ bodyText: 'Die Insolvenz ist ein Thema der Zeitung.' })).toEqual([]);
  });

  it('reports offers to recover lost crypto money', () => {
    expect(codes({ bodyText: 'Wir helfen bei der Rückgewinnung verlorener Krypto-Investitionen.' })).toEqual(['crypto-recovery']);
    expect(codes({ bodyText: 'We specialise in the recovery of stolen crypto assets.' })).toEqual(['crypto-recovery']);
    expect(codes({ bodyText: 'Ihr Krypto-Depot ist eröffnet.' })).toEqual([]);
  });

  it('reports extortion with threats and a Bitcoin demand', () => {
    const demand = 'Transfer $1250 to my Bitcoin wallet.';
    expect(codes({ bodyText: `I recorded you through your webcam. ${demand} You have 48 hours.` })).toEqual(['extortion-threat']);
    expect(codes({ bodyText: `Ich habe dich über deine Kamera aufgenommen und schicke es deine Familie. Zahle in Bitcoin an diese Adresse.` })).toEqual(['extortion-threat']);
    // One threat is not enough, and Bitcoin alone is news, not extortion.
    expect(codes({ bodyText: `Your webcam is on sale. ${demand}` })).toEqual([]);
    expect(codes({ bodyText: 'Der Bitcoin-Kurs steigt, die Wallet-Adresse steht im Konto.' })).toEqual([]);
  });

  it('notes ads posing as a report and passwords in plain text', () => {
    expect(codes({ subject: 'Sonderbericht: Das neue Ritual' })).toEqual(['advertorial']);
    expect(codes({ bodyText: 'Ihr Passwort: Xy7!abcd' })).toEqual(['plain-password']);
    expect(codes({ bodyText: 'Ihr Passwort: bitte nie weitergeben' })).toEqual([]);
  });

  it('counts an insolvency offer at full strength', () => {
    expect(assess([finding('liquidation-offer')]).level).toBe('many-signs');
  });
});

describe('assess', () => {
  it('gives no all-clear level from uncounted signals', () => {
    const result = assess([finding('no-check-results'), finding('return-path-other-domain'), finding('message-id-missing')]);
    expect(result.level).toBe('no-signs');
    expect(result.reasons).toEqual([]);
  });

  it('keeps weak signals at some signs', () => {
    expect(assess([finding('reply-to-other-domain')]).level).toBe('some-signs');
    expect(assess([finding('reply-to-signed-sender')]).level).toBe('no-signs');
    expect(assess([finding('link-text-signed-sender')]).level).toBe('no-signs');
    expect(assess([finding('dkim-failed')]).level).toBe('some-signs');
  });

  it('reaches many signs by one strong or several weaker signals', () => {
    expect(assess([finding('spf-failed')]).level).toBe('many-signs');
    expect(assess([finding('dkim-failed'), finding('reply-to-other-domain')]).level).toBe('many-signs');
  });

  it('flags fraud signs separately', () => {
    expect(assess([finding('brand-impersonation')]).phishingSigns).toBe(true);
    expect(assess([finding('spf-failed')]).phishingSigns).toBe(false);
  });
});

describe('buildReport', () => {
  it.each([
    ['Validate Account', 'forms.third-party.org', 'email=OWNER%40example.net', true],
    ['Verify your account →', 'forms.third-party.org', 'email=owner%40example.net', true],
    ['<img alt="Confirm your email!">', 'forms.third-party.org', 'email=owner%40example.net', true],
    ['<img alt="Confirm your email!">', 'forms.third-party.org', 'email=other%40example.net', false],
    ['Unsubscribe', 'forms.third-party.org', 'email=owner%40example.net', false],
    ['Validate Account', 'forms.third-party.org', 'email=other%40example.net', false],
    ['Validate Account', 'portal.registrar.org', 'email=owner%40example.net', false],
    ['Validate Account', 'portal.example.net', 'email=owner%40example.net', false],
  ])('checks a personalized %s action to %s with %s', (label, host, query, warn) => {
    const report = buildReport('From: verify@registrar.org\nTo: owner@example.net\nMessage-ID: <1@registrar.org>', {
      bodyHtml: `<a href="https://${host}/check?${query}">${label}</a>`,
    });
    expect(assess(report.findings).phishingSigns).toBe(warn);
  });

  it.each([
    ['El cobro mensual ha sido rechazado.', 'pay.third-party.org', true],
    ['El cobro mensual ha sido confirmado.', 'pay.third-party.org', false],
    ['El cobro mensual ha sido rechazado.', 'campaign.ct.sendgrid.net', false],
  ])('checks a payment action for %s with a link to %s', (message, host, warn) => {
    const report = buildReport('From: verify@registrar.org\nTo: owner@example.net\nMessage-ID: <1@registrar.org>', {
      bodyHtml: `<p>${message}</p><a href="https://${host}/check">Concluir Ahora</a>`,
    });
    expect(assess(report.findings).phishingSigns).toBe(warn);
  });

  it.each([
    ['billing.example.org', 'Call (202) 555-0142 to dispute this charge.', true],
    ['billing.paypal.com', 'Call (202) 555-0142 to dispute this charge.', false],
    ['service.paypal.de', 'Call (202) 555-0142 to dispute this charge.', false],
    ['billing.example.org', 'Questions? Call (202) 555-0142.', false],
  ])('checks a branded charge from %s with callback text %s', (sender, instructions, warn) => {
    const report = buildReport(`From: billing@${sender}\nMessage-ID: <1@${sender}>`, {
      subject: 'Welcome to PayPal Business',
      bodyText: `Processing Charge: $400.00. ${instructions}`,
    });
    expect(assess(report.findings).phishingSigns).toBe(warn);
  });

  it('merges content findings with warnings first', () => {
    const report = buildReport('Received: from a by b; Sun, 01 Nov 2026 10:00:02 +0100\nFrom: Amazon <x@mailer.example>\nTo: a@a.example\nSubject: Order\nMessage-ID: <1@mailer.example>', {
      bodyHtml: '<a href="https://evil.example/">www.shop.example</a>',
    });
    expect(report.hasHtml).toBe(true);
    expect(report.findings.map((entry) => entry.code)).toEqual(['brand-impersonation', 'no-check-results', 'link-text-mismatch']);
  });
});

describe('compensation payouts and replies to free mail', () => {
  it('counts a compensation payout with a large amount as a windfall', () => {
    expect(codes({ bodyText: 'Sie haben die für Sie vorgesehene Entschädigungssumme in Höhe von 20 Millionen Euro nicht erhalten.' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'Your compensation payment of 1,500,000 USD is ready.' })).toEqual(['windfall-promise']);
    expect(codes({ bodyText: 'Ihre Entschädigungszahlung für den verspäteten Flug.' })).toEqual([]);
  });

  it('flags a request to answer at a free mail address of someone else', () => {
    const body = 'Bitte übermitteln Sie die folgenden Angaben ausschließlich an diese E-Mail-Adresse: (agent.example@gmail.com)';
    expect(codes({ bodyText: body }, '', 'hijacked.example')).toEqual(['reply-freemail-in-body']);
    expect(codes({ bodyText: 'Please reply to me at agent.example@outlook.com only.' }, '', 'hijacked.example')).toEqual(['reply-freemail-in-body']);
  });

  it('leaves free mail addresses alone without a request, from the same provider or on a list', () => {
    expect(codes({ bodyText: 'Gesendet von max.example@gmail.com am Montag.' }, '', 'shop.example')).toEqual([]);
    expect(codes({ bodyText: 'Please reply to me at me.example@gmail.com.' }, '', 'gmail.com')).toEqual([]);
    expect(codes({ bodyText: 'Antworten Sie an info@shop.example.' }, '', 'other.example')).toEqual([]);
    expect(codes({ bodyText: 'Contact me at dev.example@gmail.com for the patch.' }, '', 'apache.example', { isList: true })).toEqual([]);
  });
});

describe('local part of the address as a name and SAISON', () => {
  const me = { recipientAddresses: ['trinklein@mine.example'] };

  it('flags the lower-case local part used as a name', () => {
    expect(codes({ bodyText: 'Guten Abend trinklein, es macht einen krank.' }, '', 'shop.example', me)).toEqual(['local-part-as-name']);
    expect(codes({ subject: 'trinklein Pillen Pharma', bodyText: 'Hallo' }, '', 'shop.example', me)).toEqual(['local-part-as-name']);
    expect(codes({ bodyText: 'zodrik 様\nご利用ありがとうございます。' }, '', 'shop.example', { recipientAddresses: ['zodrik@mine.example'] })).toContain('local-part-as-name');
  });

  it('leaves a real name, a short local part and lists alone', () => {
    expect(codes({ bodyText: 'Guten Abend Herr Trinklein, Ihre Bestellung.' }, '', 'shop.example', me)).toEqual([]);
    expect(codes({ bodyText: 'Hallo max, neue Nachricht.' }, '', 'shop.example', { recipientAddresses: ['max@mine.example'] })).toEqual([]);
    expect(codes({ bodyText: 'Hello trinklein, the build failed.' }, '', 'shop.example', { ...me, isList: true })).toEqual([]);
  });

  it('knows the SAISON card', () => {
    expect(codes({ bodyText: 'Hallo' }, 'SAISON ID', 'vpgs.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'セゾンカード', 'vpgs.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'SAISON CARD', 'saisoncard.co.jp')).not.toContain('brand-impersonation');
  });

  it('knows OpenAI and brand names written with lookalike letters', () => {
    expect(codes({ bodyText: 'Hallo' }, 'OpenAl', 'freeway.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'ChatGPT Billing', 'freeway.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'SPECIAL_LlDL', 'shop.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'PayPa1', 'shop.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'Arnazon', 'shop.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'OpenAI', 'openai.com')).not.toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'ChatGPT', 'openai.com')).not.toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'Opener Alarm', 'shop.example')).not.toContain('brand-impersonation');
  });

  it('knows brand names written entirely in Cyrillic or Greek lookalike letters', () => {
    // "РауРаІ" and "Αpplе" contain no Latin letter at all.
    expect(codes({ bodyText: 'Hallo' }, 'РауРаІ', 'academy.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'Αpplе', 'shop.example')).toContain('brand-impersonation');
    expect(codes({ bodyText: 'Hallo' }, 'Собака', 'shop.example')).not.toContain('brand-impersonation');
  });
});

describe('patterns added on 2026-11-29', () => {
  it('counts Spaces and Azure storage as public hosting', () => {
    expect(codes({ bodyText: 'https://abc.fra1.digitaloceanspaces.com/x' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://abc.blob.core.windows.net/x' })).toEqual(['link-public-host']);
  });

  it('sees words split by hidden snippets, also when the markup arrives as text', () => {
    const split = 'abcdefg'.split('').join('<span style="display:none">x7Qd</span>');
    const escaped = split.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    expect(codes({ bodyHtml: split })).toEqual(['hidden-characters']);
    expect(codes({ bodyHtml: escaped })).toEqual(['hidden-characters']);
    expect(codes({ bodyHtml: 'Hallo <span style="display:none">preview</span> Welt' })).toEqual([]);
  });

  it('reads a brand through accents and knows a sender named ING', () => {
    expect(codes({}, 'Ļedger', 'oculus.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Ļedger', 'ledger.com')).toEqual([]);
    expect(codes({}, 'ING', 'flotte.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'ING', 'ing.de')).toEqual([]);
    expect(codes({}, 'Dipl.-Ing. Muster', 'flotte.example')).toEqual([]);
  });

  it('doubts a brand domain that no check confirms', () => {
    const none = { result: 'none', domain: null, forgeable: false } as unknown as NonNullable<MailContext['authentication']>['spf'];
    const pass = { ...none, result: 'pass' } as typeof none;
    const auth = (spf: typeof none) => ({ authentication: { spf, dkim: null, dmarc: null } as unknown as MailContext['authentication'] });
    expect(codes({}, 'Bank', 'commerzbank.de', auth(none))).toEqual(['brand-domain-unverified']);
    expect(codes({}, 'Bank', 'commerzbank.de', auth(pass))).toEqual([]);
    expect(codes({}, 'Bank', 'commerzbank.de')).toEqual([]);
    expect(codes({}, 'Bank', 'shop.example', auth(none))).toEqual([]);
  });
});

describe('patterns added on 2027-01-01', () => {
  it('notices an authority domain that stands in the path of another site', () => {
    const found = findContentIssues(
      { ...empty, bodyText: 'https://shop.example/abc.go.jp' },
      { fromName: '', fromDomain: 'shop.example', fromAddress: null, hasReplyHeaders: false, recipientAddresses: [] },
    );
    expect(found).toEqual([{ code: 'link-path-authority', severity: 'warning', params: { shown: 'abc.go.jp', host: 'shop.example' } }]);
    expect(codes({ bodyHtml: '<a href="https://shop.example/www.irs.gov/">Open</a>' })).toEqual(['link-path-authority']);
    expect(codes({ bodyText: 'https://shop.example/service.gov.uk?id=1' })).toEqual(['link-path-authority']);
  });

  it('leaves authorities, archives and ordinary files alone', () => {
    for (const url of ['https://www.nta.go.jp/', 'https://www.usa.gov/irs.gov', 'https://archive.example/web/2026/https://www.irs.gov/', 'https://scan.example/domain/irs.gov', 'https://shop.example/gov', 'https://shop.example/list.go', 'https://shop.example/?u=irs.gov']) {
      expect(codes({ bodyText: url }), url).toEqual([]);
    }
  });

  it('sees a random name below it.com', () => {
    expect(codes({}, '', 'mail.mkzxcnsd.it.com')).toEqual(['random-sender-domain']);
    expect(codes({}, '', 'shop.it.com')).toEqual([]);
  });
});

describe('patterns added on 2026-12-30', () => {
  it('counts lnk.ua as a shortener, but not a longer name that ends the same way', () => {
    expect(codes({ bodyText: 'https://lnk.ua/abc' })).toEqual(['link-shortener']);
    expect(codes({ bodyText: 'https://blnk.ua/abc' })).toEqual([]);
  });
});

describe('patterns added on 2026-12-15', () => {
  it('counts abre.ai and share.google as shorteners, Apps Script and justpaste.it as public hosting', () => {
    expect(codes({ bodyText: 'https://abre.ai/xyz' })).toEqual(['link-shortener']);
    expect(codes({ bodyText: 'https://share.google/abc' })).toEqual(['link-shortener']);
    expect(codes({ bodyText: 'https://script.google.com/macros/s/abc/exec' })).toEqual(['link-public-host']);
    expect(codes({ bodyText: 'https://justpaste.it/ik1y7' })).toEqual(['link-public-host']);
  });

  it('knows more wording of fake liquidation sales', () => {
    expect(codes({ bodyText: 'als beauftragte Kanzlei eines StaRUG-Verfahrens senden wir den Katalog' })).toEqual(['liquidation-offer']);
    expect(codes({ bodyText: 'ein paar Dinge aus einer Betriebsauflösung' })).toEqual(['liquidation-offer']);
    expect(codes({ bodyText: '54 Positionen, die zur Veräußerung freigegeben sind' })).toEqual(['liquidation-offer']);
    expect(codes({ bodyText: 'Wir lösen unser Depot in Düsseldorf auf' })).toEqual(['liquidation-offer']);
    expect(codes({ bodyText: 'Die Starugbahn fährt heute nicht' })).toEqual([]);
  });

  it('knows Advanzia, Interactive Brokers and HUK-COBURG', () => {
    expect(codes({}, 'Advanzia Bank S.A.', 'golfershikshajain.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Interactive Brokers Secure', 'bwibrg.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'Interactive Brokers', 'interactivebrokers.com')).toEqual([]);
    expect(codes({}, 'HUK-COBURG', 'lgzgjocmaxz.example')).toEqual(['brand-impersonation']);
    expect(codes({}, 'HUK-COBURG', 'huk.de')).toEqual([]);
  });

  it('leaves template fields in the text alone, as build scripts and newsletters quote them', () => {
    expect(codes({ bodyText: 'name: ${{ github.workflow }}' })).toEqual([]);
    expect(codes({ bodyText: 'Hallo {{email}}, Ihr Konto' })).toEqual([]);
  });
});
