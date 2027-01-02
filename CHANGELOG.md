# Changelog

Changes that people using SMT Watcher notice. The version is set in `package.json`, and each uploaded version gets a Git tag such as `v0.3.0`.

Each uploaded version raises the last number by one, whatever it changes. The Thunderbird extension has its own version, `thunderbirdVersion` in `package.json`, and is only released when `npm run check:thunderbird` reports that its build changed. `1.0.0` follows once the levels are measured on other people's emails.

## Unreleased

- Reads crafted emails with thousands of unfinished tags, very long words or hidden snippets in well under a second instead of minutes.
- Checks up to 200 selected emails from the Thunderbird toolbar and groups possible campaigns locally. Stop a check to keep the results so far. Reports still open as individual drafts.
- Groups possible campaigns within a local batch using similar message text and a shared destination, reply address, phone number or Bitcoin address. Inspect a group or save the filtered list as CSV. Grouping never changes the assessment of an email.
- Shows a possible fraud or spam pattern alongside the findings that support it. The batch list includes the same label. The explanation does not change the assessment level or the phishing flag.
- Adds an optional local QR scan to the website and Thunderbird. It reads embedded PNG and JPEG images, displays detected web hosts as plain text and runs the existing link checks without opening the targets. A QR code alone leaves the assessment unchanged.
- Checks DHL, BahnBonus, N26 and Easybank action links for lookalike domains and destinations embedded in redirect parameters. The result shows both the button domain and the possible destination when they differ.
- Checks nested links to hosted HTML pages and personalized account confirmation links. These checks work offline without opening the links.

## 0.5.90 - 2027-01-01

- Checks more ways of asking readers to redeem BahnBonus points, pay a DHL fee, verify an N26 identity or activate Easybank two-factor authentication. The check still requires a matching request and a button outside the known brand domains.
- Reads button labels across formatting, punctuation and arrows. For buttons without text, it also checks image descriptions and accessible labels without loading images.
- Thunderbird 0.5.72 includes the checks from both 0.5.89 and 0.5.90.

## 0.5.89 - 2027-01-01

- A link that ends in a public authority's domain, such as `name.example/abc.go.jp`, but leads to another site is now pointed out.
- Random sender names below `it.com` are recognised, as each name there belongs to its own owner.

## 0.5.88 - 2026-12-30

- Links through the short link service lnk.ua now count as short links, which hide where they lead.
- Thunderbird 0.5.71 includes the same check.

## 0.5.87 - 2026-12-29

- Dating spam from a free email address is also recognised when it only shows buttons such as "Chatte jetzt" and names no service.
- Thunderbird 0.5.70 includes the same check.

## 0.5.86 - 2026-12-28

- Emails that pose as the Pokémon Card Game, Pokémon Center or Pokémon Trainer Club now get a fraud warning.
- Thunderbird 0.5.69 includes the same check.

## 0.5.85 - 2026-12-26

- An email with a long block of random letters and digits that you cannot see now shows many signs. Current casino and prize spam uses such blocks to get past spam filters.
- The explanation for hidden text covers both ways: far below the message or hidden in the code.
- Thunderbird 0.5.68 includes the same check.

## 0.5.84 - 2026-12-26

- Messages from the contact form are less likely to end up in the operator's spam folder.
- The contact form can send through a mail server with a login. If that server refuses a message, the form says so instead of "sent".
- Two people who send the same short text on the same day both get through. Only a repeat from the same email address is dropped.
- The privacy policy says that the hash of the text includes the email address.

## 0.5.83 - 2026-12-26

- The contact form keeps out more spam: each form works once, the browser solves a small puzzle in the background, and there are limits per day. The message stays in the form if sending fails.
- The privacy policy describes the new checks.
- New sign: the sender shows a Gmail address, but the email carries no Gmail signature and came from another server.
- New sign: the email asks for an app from an unknown source to be installed and allowed.
- New sign: a bulk email asks for a read receipt, which would tell the sender that the address is in use.
- Google links with a hidden target count like short links, and "711オンライン" counts as an imitation of 7-Eleven.
- Thunderbird 0.5.67 includes the same checks.

## 0.5.82 - 2026-12-26

- The German page and the preview image for shared links also say SMT Watcher. The name is no longer translated.
- An email whose link to unsubscribe leads to plain file storage, such as Google Cloud Storage, now shows many signs. Nobody can unsubscribe there.
- Thunderbird 0.5.66 includes the same changes.

## 0.5.81 - 2026-12-25

- AUTO1, Easybank, 7-Eleven and Office 2024 count as brands that phishing imitates, also in the spelling "Autos1com" of fake car dealers.
- Checks where a button to activate 2FA for Easybank leads.
- New sign: a logo is loaded from an image search or from Wikimedia instead of the sender's server.
- New sign: a Gmail email to someone else was sent on by a server that does not belong to Google.
- Disguised letters now include small capitals such as "ᴜʙᴇʀ".
- Links that pass through another site to free public hosting count like direct links to it.
- This version includes 0.5.80, which was never uploaded.
- Thunderbird 0.5.65 includes the same checks.

## 0.5.79 - 2026-12-21

- Checks where buttons for BahnBonus points, DHL payments and N26 identity checks lead, even when the footer links to the real site.
- Recognizes suspicious vehicle catalogues and large promised donations with EUR after the amount.
- Flags a pattern of dating ads sent from free email accounts as spam without assuming phishing.
- Thunderbird 0.5.64 includes the same checks.

## 0.5.78 - 2026-12-18

- The footer links to ravenomaly.com with a small raven logo.

## 0.5.77 - 2026-12-18

- An email whose links all lead to free public hosting, one of them to an uploaded web page, now shows many signs instead of some. This catches a spam wave of autumn 2026 with pages in Google Cloud Storage.
- The Thunderbird extension 0.5.63 has the same check.

## 0.5.76 - 2026-12-15

- New sign: the sending program is a home-made mass-mailing script or a random name.
- New sign: Gmail noted that the email was first written from an address at another domain.
- New sign: the sender address lies under an invented subdomain of a free mail domain such as live.nl.
- A template field left in a header line, such as `{{apple.co.jp}}` in Feedback-ID, counts as an unfilled placeholder.
- More wording of fake liquidation sales counts, such as StaRUG proceedings, a business closure or goods released for sale.
- Advanzia, Interactive Brokers and HUK-COBURG count as brands that phishing imitates.
- abre.ai and share.google count as URL shorteners, Google Apps Script and justpaste.it as free public hosting, and Cloudzy servers as rented cloud servers.
- The Thunderbird extension 0.5.62 has the same checks.

## 0.5.75 - 2026-12-08

- The email address in the imprint and privacy policy is only put together in the browser, so that simple address harvesters do not find it in the page's files.

## 0.5.74 - 2026-12-08

- robots.txt asks AI training crawlers to stay away.

## 0.5.73 - 2026-12-08

- The imprint now contains an objection to direct marketing and a note on applicable law, in German and English.

## 0.5.72 - 2026-11-29

- New sign: an entry of the delivery route that is more than half a year older than the arrival, as spam templates paste in.
- New sign: a delivering server whose name has a cheap ending such as .sbs or .pics.
- New sign, also a fraud warning: the sender address is at a known brand, but neither SPF, DKIM nor DMARC passed.
- Words split by hidden snippets count as invisible characters, also when the markup arrives as text.
- Brand names written with accents, such as “Ļedger”, and a sender named exactly “ING” count as brand imitation.
- Links to DigitalOcean Spaces and Azure storage count as free public hosting, and servers of the Etik public cloud as rented cloud servers.
- The Thunderbird extension 0.5.61 has the same checks.

## 0.5.71 - 2026-11-27

- The Thunderbird extension 0.5.60 asks for access to smtwatcher.com when you report an email or look up its sender, if Thunderbird has not granted it yet. Before, the request failed until access was switched on by hand.
- A source now counts once per sender domain in the sender database. Before, reports of one domain with different links each counted again, so that one source could make a domain readable and rated on its own.
- Abuse reports also blank blind copies (Bcc) and forwarding headers such as Resent-To, which could name you or someone you forwarded to.
- A damaged Outlook `.msg` file can no longer freeze the page while its RTF text is unpacked.
- Hashes of addresses, rate counts and the day key are deleted on time by an hourly job, not only when the next person uses the page.
- The contact form limits messages per source as well as in total, so that one sender cannot block it for everyone. The privacy policy says so.

## 0.5.70 - 2026-11-26

- Search engines no longer follow the link for reporting a translation error, so they stop fetching one contact form per page.

## 0.5.69 - 2026-11-21

- The start page has a short list of what the check looks at, in every language.
- Shared links show a preview image, in German for the German pages. The site also has a favicon.ico and an icon for the home screen on Apple devices.

## 0.5.68 - 2026-11-21

- The start page and the help page also exist in German at https://smtwatcher.com/de/, so that searches in German find them. Both always open in German; the language you chose stays for the other pages.

## 0.5.67 - 2026-11-21

- SMT Watcher moved to https://smtwatcher.com. The former address smtw.pixel-heaven.net forwards there, reports and lookups included.
- The Thunderbird extension 0.5.59 talks to smtwatcher.com. If Thunderbird has not granted access to it yet, switch it on under the extension's permissions.

## 0.5.66 - 2026-11-21

- The Thunderbird extension 0.5.58 may also reach smtwatcher.com, the address the page moves to soon. Thunderbird asks once for this permission when it updates. The extension still talks to the current server; after the move, the next version switches over without asking again.

## 0.5.65 - 2026-11-20

- An email from a free mail address such as Gmail that names another person at the same service in To, while it reached you, is now noted as addressed to a stranger.
- The recipient is now taken from your own provider's delivery lines, not from those of a server the email passed earlier.

## 0.5.64 - 2026-11-19

- The explanations for the three account checks of 0.5.63 are now available in all languages, not only English and German.

## 0.5.63 - 2026-11-19

- An account button that passes your email address to an unrelated domain, a Spanish "payment rejected" notice whose button leads elsewhere, and a fake PayPal, Amazon, Apple or Microsoft charge that asks you to call to cancel it now count as account requests with the fraud warning, each with its own explanation in English and German.

## 0.5.62 - 2026-11-19

- A signed email that asks you to confirm your account and links only to the sender's own or same-named domain, with no other sign, no longer shows the fraud warning. It still shows some signs.

## 0.5.61 - 2026-11-19

- A declined or failed payment with a link to "update billing", as in fake antivirus renewals, now counts as a request for account details.
- A sender name with "MIGROS" from a domain that is not the Swiss retailer's is now marked as impersonating a brand.

## 0.5.60 - 2026-11-18

- A sender name such as "ANA公式" (official ANA) from a domain other than ana.co.jp is now marked as impersonating the Japanese airline, as seen in fake mileage emails.

## 0.5.59 - 2026-11-14

- Fake storage alerts such as "Your storage is full", "You have run out of space" or "Syncing disabled" are now counted as a lure to a login page when the email has a link.
- A promised windfall now also counts when the currency stands before the amount, as in "€3,540,225.33" or "USD 2,500,000".

## 0.5.58 - 2026-11-13

- A sender name written entirely in Cyrillic or Greek letters that look like Latin ones, such as a fake "PayPal", is now marked as impersonating a brand.

## 0.5.57 - 2026-11-13

- For an extortion email, Austria and Switzerland get their own checked way: forwarding to the cybercrime reporting office of the Bundeskriminalamt, or to the address the Swiss Federal Office for Cybersecurity asks for, with its online form. For other countries, the hint to go to the police is shown in bold.

## 0.5.56 - 2026-11-13

- For an extortion email, the report view shows where to turn: the online police stations of the German states, and Chainabuse for every Bitcoin address named in the email, to copy, look up and report publicly.

## 0.5.55 - 2026-11-13

- 50 more brands that are often imitated are checked, among them Revolut, ADAC, Deutsche Bahn, Facebook, Anthropic and Claude AI. A first name such as Claude alone does not count as a brand.

## 0.5.54 - 2026-11-13

- Each page has its own title, which follows the chosen language, such as "Is this email genuine? – SMT Watcher".
- Search engines find a description, the page's address and a sitemap. The start page and the help carry their English text in the page itself, so it is readable before the script runs.
- The imprint and the privacy policy no longer appear as search results of their own.

## 0.5.53 - 2026-11-13

- Emails that pose as OBI from another domain are now marked as impersonating a brand.

## 0.5.52 - 2026-11-12

- Emails that pose as UPS from another domain are now marked as impersonating a brand.
- A sender domain made of six or more letters without a vowel, such as qthshtjc.com, now counts as a sign. Such names are registered in bulk for spam.

## 0.5.51 - 2026-11-12

- The address with www. leads to the page without it, so the page has one address only.

## 0.5.50 - 2026-11-12

- The sender database moved from a separate database server to a single file in a closed folder of the page's own server. Reports and lookups work as before, and the data stored did not change.

## 0.5.49 - 2026-11-12

- Only the current version of the Thunderbird extension can be downloaded from the page. Older packages are removed with each update.

## 0.5.48 - 2026-11-12

- The contact form only accepts messages sent from this site, so other websites cannot make their visitors send messages through it.
- Reports and lookups from an IPv6 connection count once per connection instead of once per address, so the hourly limit cannot be avoided by changing addresses.

## 0.5.47 - 2026-11-12

- The page now always opens encrypted: an address with http:// leads to https://.

## 0.5.46 - 2026-11-12

- A message from the contact form now tells the operator how long it took to fill in.

## 0.5.45 - 2026-11-12

- The contact form no longer drops a message when the clock on your device is wrong. It now measures how long the form was open instead.

## 0.5.44 - 2026-11-11

- OpenAI and ChatGPT now count as imitated brands.
- A brand name written with lookalike letters in the sender's name, such as "OpenAl" with a small L or "PayPa1", now counts as an imitated brand.

## 0.5.43 - 2026-11-11

- New sign: the email calls you by the part of your address before the @, such as "Hello jane", instead of your name.
- The Japanese SAISON card now counts as an imitated brand.

## 0.5.42 - 2026-11-10

- Check results that some providers, such as All-Inkl, write in an unusual place are now read instead of being reported as missing. A passed check from there never makes an email look safer.

## 0.5.41 - 2026-11-10

- A promised compensation payout with a large amount now counts as a windfall promise, a sign of fraud.
- New sign: the text asks you to answer at a free mail address that does not belong to the sender.

## 0.5.40 - 2026-11-09

- New sign: an email that a rented cloud server (Google Cloud, Contabo, OVH) handed straight to your provider.
- New sign: an email dated more than two hours after your provider received it.

## 0.5.39 - 2026-11-09

- Fake storage alerts such as "storage limit reached" or "Cloud services disabled" with a link now count as a request for your account, in English, German and Japanese.

## 0.5.38 - 2026-11-08

- New sign: extortion emails that claim to have videos of you or access to your device and demand Bitcoin.
- "Bestätigen Sie Ihre Daten" and "Daten jetzt bestätigen" now count as a request for your data, as in fake bank emails.

## 0.5.37 - 2026-11-08

- Switzerland: the report view says that SECO can only take legal action against people and companies in Switzerland.

## 0.5.36 - 2026-11-07

- The start page points Thunderbird users to the add-on, right under the drop zone, with the download and how to install it.

## 0.5.35 - 2026-11-07

- The Thunderbird extension is no longer offered in the Thunderbird catalog, but as a download on this page. Installed from there, it updates itself from this page.

## 0.5.34 - 2026-11-07

- New signs: a gift that someone supposedly ordered for you and that only needs the shipping paid, in German and English, text pushed far below the message to fool spam filters, and a To field that names a stranger while you only got the email in Bcc.

## 0.5.33 - 2026-11-06

- Austria: the report view says that the Fernmeldebüro's form must be signed.
- Switzerland: the report view asks you to attach the original file in SECO's form.

## 0.5.32 - 2026-11-06

- Austria: the report to the Fernmeldebüro now follows its answer. It asks for its signed form and the email as a separate attachment, and says that senders abroad cannot be prosecuted.
- Switzerland: spam is now reported to SECO through its form for unfair business practices, which SECO named for this.

## 0.5.31 - 2026-11-06

- Sender names written in raw UTF-8, such as "Jürgen Müller" without encoding, are no longer garbled and no longer count as a garbled sender name.
- A sender name with several addresses is checked for each of them, not only the first.
- An Outlook file with an empty HTML part now falls back to its RTF body.
- Links are read as a browser reads them: without quotes, with ">" in another attribute, and never from data-href instead of href.

## 0.5.30 - 2026-11-06

- An offer of goods from an insolvency now counts at full strength.
- New signs: offers to recover lost crypto money, ads posing as a special report, a password sent in plain text, replies that go to a free mail address while the sender writes from its own domain, and a To field that names only the sender's domain while the email went to someone else.

## 0.5.29 - 2026-11-06

- The Thunderbird extension is listed on addons.thunderbird.net, and the start page links to it in the Thunderbird guide.
- New signs for mass mailings: hidden recipients, where To is missing or only says "undisclosed-recipients", and a missing subject.
- An "ATM card" with a large sum now counts as a windfall promise.

## 0.5.28 - 2026-11-05

- Before sending an answer to the sender database, the page now explains in plain words what would be sent.
- The privacy policy names the public spam and phishing collections that the sender database starts with, and the legal basis for them.
- A Reply-To on another domain counts again for emails sent through a list, such as a Google Group, even if the sender signed. Spammers sign their own domain and send through a group there.
- The section for senders is now six short, general tips. It no longer lists this email's findings, ticks off topics, links to reference pages or offers a checklist.

## 0.5.27 - 2026-11-05

- Emails from mailing lists no longer count as suspicious because replies go to the list: a Reply-To that is the list's own posting address is no sign, unless it is a free mail service. Links to your own computer or a private network, such as 127.0.0.1, no longer count as links to an IP address.

## 0.5.26 - 2026-11-05

- A sender domain without an ending such as .com, which cannot exist, counts as a clear sign. Links to Google Cloud Run (run.app) count as free hosting, more link shorteners are recognised, and requests to verify an account or mailbox are also read in English, Spanish, Portuguese and French.

## 0.5.25 - 2026-11-05

- When a spam filter on the way to you marked an email as spam and no sender signed it, that counts as a clear sign. A verdict of no spam is ignored, as a sender could forge it.

## 0.5.24 - 2026-11-05

- Paraguay and Panama are in the country list: phishing goes to their national CERTs, in Spanish.
- Morocco is in the country list, with the e-Blagh platform for criminal content, reported in French.
- Tanzania and Rwanda are in the country list: Tanzania with its CERT's form for spam, phishing and child abuse content, Rwanda with its CSIRT for phishing.
- Malaysia, Nigeria and Mauritius are in the country list: Malaysia and Nigeria with their CERTs for phishing, Mauritius with its national cybercrime reporting system for all three cases.
- Kenya and Ghana are in the country list. Their national CERTs take spam, phishing and abuse material of children: Kenya through an online form that can be used anonymously, Ghana by email.

## 0.5.23 - 2026-11-05

- Hong Kong, South Africa and the Philippines are in the country list. The Philippines have the CICC complaint form for phishing. Hong Kong has OFCA for spam and HKCERT for phishing. South Africa has the Information Regulator for spam, the national CSIRT for phishing and the Film and Publication Board hotline for abuse material of children.
- Japan and South Korea are in the country list, with reports in Japanese and Korean. Japan has the Council of Anti-Phishing Japan for phishing and the Internet Hotline Center for abuse material of children; spam shows "not checked", with the phone number of the spam centre, whose site was in maintenance. South Korea has the communications standards commission for illegal content; spam and phishing show "not checked" with the hotlines 118 and 112.
- India is in the country list: phishing and fraud go to the National Cyber Crime Reporting Portal, which needs an Indian mobile number, and abuse material of children to its anonymous form. Spam shows "not checked". A browser in the Indian time zone starts with India.

## 0.5.22 - 2026-11-05

- The header holds the country next to the language. Both are fields with a list: typing a few letters or a code such as "AT" shortens the list. The country starts from your time zone, which the browser knows without asking anyone, then from the browser language, and the page remembers your choice in the browser. The country in the report view is the same choice.

## 0.5.21 - 2026-11-05

- Two more signs: a sender or link domain with a cheap ending common in spam, such as .xyz, .vip or .bond, counts as a weak sign, and a sender that calls itself a department such as "IT Helpdesk" or "Administrator" from a domain other than yours counts as a clear one.
- Chile is in the country list, with the national cybersecurity agency for phishing.
- Uruguay, Moldova and Singapore are in the country list, each with one checked body.

## 0.5.20 - 2026-11-04

- Words that mix Latin with Cyrillic or Greek look-alike letters, such as a brand name spelled with a Cyrillic "а", count as a strong sign. Imitated crypto wallets such as MetaMask, Ledger and Trezor are recognized, and links to Firebase hosting count as free hosting.
- Australia, New Zealand, Iceland, Argentina and Colombia are in the country list. Where Iceland and Colombia have no checked body for spam, the page says what is known.
- Phone numbers are read in the format of the chosen country, such as (212) 555-0199 in the United States or 02 9374 4000 in Australia, and checked against the number ranges of that country. For "another country", only numbers with a country code count.
- Domains are grouped by the Public Suffix List, so that a sender at an ending such as ac.in, gov.br or a Japanese city domain is no longer mistaken for the ending itself. This matters for sender checks, links and the sender database.

## 0.5.19 - 2026-11-04

- Phishing that passes every sender check is recognized more often: a sender name that contains the name of your own email domain while the email comes from elsewhere, a greeting with your email address instead of your name, links to free hosting such as IPFS, Vercel or Netlify, and imitated brands such as DocuSign, Walmart or Roundcube.
- The United States and Canada are in the country list. Reports go to the FTC, the Anti-Phishing Working Group and the NCMEC CyberTipline, or to the Spam Reporting Centre, the Canadian Anti-Fraud Centre and Cybertip.ca, all in English. A browser set to American or Canadian English, or Canadian French, starts with that country.
- Mexico and Brazil are in the country list. Mexico has Profeco and Te Protejo México, and for phishing the page opens the abuse contact and names the Guardia Nacional's phone number 088. Brazil has CERT.br and SaferNet, and reports to them are written in Brazilian Portuguese.
- Addresses at large North American providers such as comcast.net or rogers.com are treated as free mail, like gmail.com.

## 0.5.18 - 2026-11-04

- A report to the sender database is only marked "assessment is wrong" while the chosen answer still contradicts the level. Before, the mark stayed after switching to the answer that agrees with it. For "some signs", the button no longer preselects an answer, as that level can be wrong either way.

## 0.5.17 - 2026-11-03

- A promised large sum is also recognized when written as "US-Dollar" or with "$", as in a donation scam that reached only "some signs" before.

## 0.5.16 - 2026-11-03

- An address that does not exist shows a page in the style of SMT Watcher with a link back, instead of the server's plain error.

## 0.5.15 - 2026-11-03

- The report view says that SMT Watcher is an independent project, does not act for any of the bodies it names, and is not checked or endorsed by them.

## 0.5.14 - 2026-11-03

- The page also reads an email source saved as a .txt file, as phones cannot save .eml files. Byte order marks, plain line breaks and UTF-16 from Windows editors are handled.
- The guide has a note for smartphones: copy the headers or source and paste them, or save them as a .txt file.
- The guide on getting an email or its headers is grouped by program, each with its own fold, so that only the program in use is open.

## 0.5.13 - 2026-11-03

- The Malta hotline says that reports are anonymous and need only the web address.
- For people who run their own copy: the operator's name, address and email address are now settings in `.env.local` instead of being part of the code.

## 0.5.12 - 2026-11-03

- Malta now has a checked body for illegal content: ChildWebAlert of the BeSmartOnline! project.

## 0.5.11 - 2026-11-03

- The guide on getting an email out of a mail program now also covers saving a file from Gmail and saving a file or copying the source in Thunderbird.

## 0.5.10 - 2026-11-03

- More checked bodies: AnmeldDet (Red Barnet) for illegal content in Denmark, CERT.PT for phishing in Portugal, DNSC's PNRISC platform for phishing in Romania and the SafeNet.bg hotline for illegal content in Bulgaria. Lithuania now links to NKSC's own form for fake sites.

## 0.5.9 - 2026-11-03

- With the page in Bulgarian, an email mostly in Cyrillic no longer gets the note "Written in an unexpected script" and no longer counts toward the level, as Bulgarian is written in Cyrillic. Other scripts and other page languages are unchanged.

## 0.5.8 - 2026-11-03

- The page is now also in Bulgarian, Romanian, Greek, Estonian, Latvian, Lithuanian and Croatian, 23 languages in all.
- Reporting for Bulgaria (KZP, CERT Bulgaria), Romania (esc_ABUZ), Greece (SafeLine), Cyprus (CSIRT-CY), Estonia (CERT-EE, Vihjeliin), Latvia (CERT.LV, Drossinternets.lv), Lithuania (NKSC, Švarus internetas) and Croatia (CERT.hr, Centar za sigurniji internet). Reports to these bodies are in the language of the country. Malta is in the list without a checked body, and its reports are in English.
- Where no checked body is known for a case, the page says so plainly and opens the abuse contact of the sending server as the remaining way to report.

## 0.5.7 - 2026-11-03

- The page is now also in Dutch, Polish, Danish, Czech, Slovak, Hungarian, Slovenian, Swedish, Finnish, Spanish, Portuguese and Norwegian, 16 languages in all.
- Reporting for Belgium (Safeonweb, Child Focus), the Netherlands (Fraudehelpdesk, Offlimits), Poland (CERT Polska, Dyżurnet.pl), Denmark (Forbrugerombudsmanden), the Czech Republic (ÚOOÚ, StopOnline), Luxembourg (CIRCL, BEE SECURE Stopline), Slovakia (SK-CERT, Stopline.sk), Hungary (NMHH Internet Hotline), Slovenia (SI-CERT, Spletno oko), Sweden (Konsumentverket, ECPAT), Finland (Kyberturvallisuuskeskus, Nettivihje), Norway (police tips), Spain (AEPD, INCIBE) and Portugal (CNPD, Linha Internet Segura). Reports to these bodies are in the language of the country.
- A "Report a translation error" link in the footer opens the contact form, which then sends the language and page with its own subject.
- Texts of reporting bodies that are not yet translated into the chosen language are shown in English.

## 0.5.6 - 2026-11-03

- The page is now also in French and Italian, chosen with a language selection in the header. The browser language decides the first choice.
- Reporting for France (Signal Spam, Phishing Initiative, PHAROS), the United Kingdom (ICO, NCSC, Internet Watch Foundation), Ireland (Data Protection Commission, Irish Internet Hotline) and Italy (Garante privacy, Polizia Postale). Reports to these bodies are in the language of the country.
- The country follows the browser language, so people in these countries start with their own.
- The "How it works" page and the privacy policy explain why the page sets no cookies.
- The fraud warning and the "How it works" page advise opening the known site in the browser instead of using links in emails.

## 0.5.5 - 2026-11-03

- A new page, "How it works", explains how to check and report an email, what the levels mean, what to keep in mind and which data leaves the browser. Every page links to it in the footer, and so does the Thunderbird extension.

## 0.5.4 - 2026-11-03

- A list of several emails can be saved as a CSV file, created in the browser.
- The advice for senders has a checklist to copy and pass on to IT.
- Fewer false alarms: a link to the same name on another ending, and shop names from Trusted Shops and Shopify.
- A closing typographic quote is no longer read as part of a link's address.
- New signs: disguised mathematical letters and a garbled sender name. ELSTER joins the imitated brands, and public file links without a region are recognized.
- A colon in a sender's name no longer hides the sender's address.
- New sign: an unfilled placeholder such as [first_name] in the sender's name or subject. Requests to update payment or account details count as requests for login details, and a numbered bulk address now counts as strongly as other strong signs.

## 0.5.3 - 2026-11-03

- Fewer false alarms: newsletters with a legal notice for their sector, padding characters from a brand's own signed domain, carriers named through a shop, HTML receipts from a signed sender and soft hyphens in a subject no longer lead to the highest level.
- Merely mentioning login details no longer leads to a fraud warning, only a request for them does.
- A numbered product title such as "2.Set" is no longer taken for a domain in a link.

## 0.5.2 - 2026-11-02

- Reporting for Switzerland: phishing to the Federal Office for Cybersecurity, and sexual abuse material of children to clickandstop.ch. Spam shows "not checked", as no official page names a channel for it. Visitors with a Swiss German browser language start with Switzerland.

## 0.5.1 - 2026-11-02

- More imitated brands are recognized, among them SumUp, Stripe, Edeka and Mastercard.
- A domain that only contains a brand's name, such as `hellweg-angebote.example`, no longer counts as that brand's own.

## 0.5.0 - 2026-11-02

- Several emails can be checked at once: they appear in a list with the most signs first, and each one opens on its own.
- A note for newsletters without signs that unsubscribing may be enough.
- Links to the public blocklist pages of Spamhaus, SpamCop and Barracuda, for checking the sending server by hand, and a tip for senders on staying off these lists.
- The "Assessment is wrong" button is now called "Improve the assessment", as it leads to the sender database.
- The abuse lookup now also works for networks listed at national registries, such as TWNIC, JPNIC, KRNIC and NIC.br.
- If a record names no abuse address, the lookup offers the network's technical or administrative contact, marked as such.

## 0.4.0 - 2026-11-02

- Reporting for Austria, with a country selection in the report view. Visitors with an Austrian browser language start with Austria.
- "Another country" in the selection, which offers the abuse contact of the sending network.

## 0.3.1 - 2026-11-02

- Imprint, privacy policy and version now sit in a footer bar at the bottom of the page.

## 0.3.0 - 2026-11-02

First numbered version, and the first public one, as a beta.

- Assessment of `.msg` and `.eml` files or pasted headers in three levels, in the browser.
- Prepared reports for Germany and the abuse contact of the sending network.
- Advice for senders checking their own emails.
- Sender database: voluntary reports, a report that an assessment is wrong, and a check of the sender against the database.
- Thunderbird extension with the same features.
- Imprint, privacy policy and contact form.
- Security design with light and dark variants.
