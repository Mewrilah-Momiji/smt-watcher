import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { relative, resolve, sep } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import { RDAP_HOSTS } from './src/core/abuseContact';
import { serverListsPhp } from './src/core/sharedLists';
import { fillStaticText, headTags, helpHtml, langFile, langSource, PAGE_LANGS, seoTitle, sitemapXml, splitLangFile, TRANSLATED_FILES } from './src/seo';

const require = createRequire(import.meta.url);

// SMTW_PROFILE=old builds with .env.old.local on top of .env.local, for example for a last release on a former server.
// Vite gives values in process.env priority over its .env files, and so does scripts/deploy.mjs.
const profile = process.env.SMTW_PROFILE;
if (profile) {
  const file = `.env.${profile}.local`;
  if (!/^[a-z0-9-]+$/.test(profile) || !existsSync(file)) throw new Error(`SMTW_PROFILE=${profile} needs the file ${file}.`);
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line);
    if (match) process.env[match[1]] = match[2].trim();
  }
}
// package.json holds both versions. The extension has its own, so that it is only released when its build changes.
const { version: pageVersion, thunderbirdVersion } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; thunderbirdVersion: string };

// The built page may only connect to the abuse contact lookup, which the user starts by clicking. Email data cannot leave the browser.
const cspBase = (database: string): string[] => [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  `connect-src ${database}${Object.keys(RDAP_HOSTS).map((host) => `https://${host}`).join(' ')}`,
  "base-uri 'none'",
];

// Only the imprint may send its form, and only to this site. The page that reads emails may not.
const cspFor = (path: string, database: string): string => {
  const imprint = path.endsWith('imprint.html');
  return [...cspBase(imprint ? "'self' " : database), `form-action ${imprint ? "'self'" : "'none'"}`].join('; ');
};

// The same list goes into the header of every response, so that scanners and files without the meta tag see it too.
// The browser applies both, so a page gets the stricter of the two. frame-ancestors only works as a header.
// It is one header for all pages, so it has to allow what the imprint needs.
const cspHeader = (): string => [...cspBase("'self' "), "form-action 'self'", "frame-ancestors 'none'"].join('; ');
const CSP_HEADER_LINE = `Header always set Content-Security-Policy "frame-ancestors 'none'"`;

// security.txt (RFC 9116) points to the contact form. It must expire within a year, so the server builds it on every
// request with Expires 364 days ahead: it never runs out, even without a deploy. Same files as on the owner's other domains.
const securityPhp = (siteUrl: string): string => `<?php
// security.txt (RFC 9116), built on every request so that Expires never runs out.
// .htaccess in this folder sends /.well-known/security.txt here. Per site only the three lines below differ.
$contact = '${siteUrl}imprint.html#contact';
$languages = 'en, de';
$hosts = ['${new URL(siteUrl).hostname.replace(/^www\./, '')}'];

// Canonical names the address that was asked for, but only one of our own domains (the Host header comes from outside).
$host = preg_replace('/^www\\./', '', strtolower($_SERVER['HTTP_HOST'] ?? ''));
if (!in_array($host, $hosts, true)) {
    $host = $hosts[0];
}

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: max-age=86400');
// Midnight UTC, 364 days ahead: under the one year the RFC recommends, and the same value all day long.
echo "Contact: $contact\\n";
echo 'Expires: ' . gmdate('Y-m-d', time() + 364 * 86400) . "T00:00:00Z\\n";
echo "Preferred-Languages: $languages\\n";
echo "Canonical: https://$host/.well-known/security.txt\\n";
`;
const SECURITY_HTACCESS = `# security.txt is built by index.php, so that its expiry date renews itself.
# Rewrite rules of the parent folder do not apply here, so the https redirect for this file is repeated.
RewriteEngine On
RewriteCond %{HTTPS} !=on
RewriteRule ^security\\.txt$ https://%{HTTP_HOST}/.well-known/security.txt [R=301,L]
RewriteRule ^security\\.txt$ index.php [L]
`;

/** The page and language of a language copy such as de/index.html, from its path. Other paths give null. */
function languagePage(id: string): ReturnType<typeof splitLangFile> | null {
  const path = relative(process.cwd(), resolve(id)).split(sep).join('/');
  const page = splitLangFile(path);
  return page.lang !== 'en' && TRANSLATED_FILES.includes(page.file) ? page : null;
}

export default defineConfig(({ mode }) => {
  const version = mode === 'thunderbird' ? thunderbirdVersion : pageVersion;
  // The extension links to the page and reaches its server, both named in .env.local, so that a copy of the code
  // does not send reports to someone else's server.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const site = mode === 'thunderbird' ? env.VITE_SITE_URL ?? '' : '';
  // Before the server moves to another address, the extension may already reach the new one. The update that then
  // switches over asks for no new permission, and installed copies can follow the old server's redirect.
  const nextSite = mode === 'thunderbird' ? env.VITE_NEXT_SITE_URL ?? '' : '';
  const addonId = env.VITE_ADDON_ID ?? '';
  // The page's own address for search engines. Without one, the build leaves out canonical links and the sitemap.
  const siteUrl = /^https:\/\/[^/]+\/$/.test(env.VITE_SITE_URL ?? '') ? env.VITE_SITE_URL! : '';
  // The normal build may not reach the database. The extension has to name the page's server.
  const databaseOrigin = mode === 'senderdb'
    ? "'self' "
    : mode === 'thunderbird' && URL.canParse(site)
      ? [site, nextSite].filter((url) => URL.canParse(url)).map((url) => `${new URL(url).origin} `).join('')
      : '';
  return {
  base: './',
  envDir: process.cwd(),
  // The operator's email address goes into the bundle as shifted character codes, so that harvesters do not find it in the files.
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __OPERATOR_EMAIL_CODES__: JSON.stringify(Array.from(env.VITE_OPERATOR_EMAIL ?? '', (char) => char.charCodeAt(0) + 1)),
  },
  ...(mode === 'thunderbird'
    ? {
        root: 'extensions/thunderbird',
        build: {
          outDir: '../../dist-thunderbird',
          emptyOutDir: true,
          rollupOptions: {
            input: { page: 'extensions/thunderbird/page.html', background: 'extensions/thunderbird/background.ts' },
            output: { entryFileNames: '[name].js' },
          },
        },
      }
    : {
        // The dev server looks for dependencies in the source pages only. The language copies exist only in the build.
        optimizeDeps: { entries: ['index.html', 'help.html', 'imprint.html', 'privacy.html'] },
        build: {
          rollupOptions: {
            // The copies per language, such as de/index.html, have no source file. The plugin "language-pages" makes them from the English one.
            input: [
              'index.html', 'help.html', 'imprint.html', 'privacy.html',
              ...PAGE_LANGS.flatMap((lang) => TRANSLATED_FILES.map((file) => resolve(langFile(file, lang)))),
            ],
          },
        },
      }),
  resolve: {
    // The .msg and RTF libraries also need these Node modules in the browser.
    alias: [
      { find: /^buffer$/, replacement: require.resolve('buffer/') },
      { find: /^string_decoder$/, replacement: require.resolve('string_decoder/') },
      { find: /^stream$/, replacement: require.resolve('stream-browserify') },
      { find: /^events$/, replacement: require.resolve('events/') },
    ],
  },
  plugins: [
    {
      // Makes de/index.html and the other language copies from the English source pages. They exist only in the build.
      name: 'language-pages',
      apply: 'build',
      enforce: 'pre',
      resolveId(id) {
        if (mode === 'thunderbird') return null;
        const page = languagePage(id);
        return page ? resolve(langFile(page.file, page.lang)) : null;
      },
      load(id) {
        if (mode === 'thunderbird') return null;
        const page = languagePage(id);
        return page ? langSource(readFileSync(resolve(page.file), 'utf8'), page.lang) : null;
      },
    },
    {
      // The imprint needs the operator's details from .env.local. The extension links to the page's imprint and needs its address.
      name: 'operator-settings',
      apply: 'build',
      configResolved(config) {
        if (mode === 'thunderbird') {
          if (!/^https:\/\/[^/]+\/$/.test(site) || !addonId) throw new Error('.env.local lacks VITE_SITE_URL (https://host/) or VITE_ADDON_ID. See .env.example.');
          if (nextSite && (!/^https:\/\/[^/]+\/$/.test(nextSite) || nextSite === site)) throw new Error('VITE_NEXT_SITE_URL must be another https://host/ than VITE_SITE_URL.');
          return;
        }
        const missing = ['VITE_OPERATOR_NAME', 'VITE_OPERATOR_STREET', 'VITE_OPERATOR_CITY', 'VITE_OPERATOR_EMAIL'].filter((key) => !config.env[key]);
        if (missing.length > 0) throw new Error(`.env.local lacks ${missing.join(', ')}. Copy .env.example to .env.local and fill it in.`);
      },
    },
    {
      // Stops the build if the operator's email address still ends up readable in a file of the page.
      name: 'no-plain-email',
      apply: 'build',
      enforce: 'post',
      generateBundle(_options, bundle) {
        const email = env.VITE_OPERATOR_EMAIL;
        if (mode === 'thunderbird' || !email) return;
        for (const [file, output] of Object.entries(bundle)) {
          const content = output.type === 'chunk' ? output.code : String(output.source);
          if (content.includes(email)) this.error(`${file} contains the operator's email address in plain text.`);
        }
      },
    },
    {
      name: 'qr-license',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'licenses/jsqr.txt', source: readFileSync('node_modules/jsqr/LICENSE', 'utf8') });
      },
    },
    {
      name: 'extension-version',
      apply: 'build',
      closeBundle() {
        if (mode !== 'thunderbird') return;
        const file = resolve('dist-thunderbird/manifest.json');
        const manifest = JSON.parse(readFileSync(file, 'utf8'));
        manifest.browser_specific_settings.gecko.id = addonId;
        // The extension is offered on the page's own server, not in a catalog, and Thunderbird looks for updates there.
        manifest.browser_specific_settings.gecko.update_url = `${site}thunderbird/updates.json`;
        manifest.host_permissions = [site, nextSite].filter(Boolean).map((url) => `${url}*`);
        writeFileSync(file, JSON.stringify({ ...manifest, version }, null, 2));
      },
    },
    {
      // The server's PHP reads the lists it shares with the page from this file, so that they have one source.
      name: 'server-lists',
      apply: 'build',
      generateBundle() {
        if (mode !== 'thunderbird') this.emitFile({ type: 'asset', fileName: 'private/lists.php', source: serverListsPhp() });
      },
    },
    {
      // Search engines get each page's text in its language (English, or the language of its folder), a title and description, and, with VITE_SITE_URL set,
      // its address, preview data and a sitemap. The extension is not a website and gets none of it.
      name: 'search-engines',
      apply: 'build',
      transformIndexHtml(html, { path }) {
        if (mode === 'thunderbird') return html;
        const { file, lang } = splitLangFile(path.replace(/^\//, ''));
        const senderDb = env.VITE_SENDER_DB === '1';
        const title = seoTitle(file, lang);
        let filled = fillStaticText(html, senderDb, lang);
        if (title) filled = filled.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
        if (file === 'help.html') filled = filled.replace('<main id="legal" class="legal" data-page="help"></main>', `<main id="legal" class="legal" data-page="help">${helpHtml(senderDb, lang)}</main>`);
        return { html: filled, tags: headTags(file, siteUrl, senderDb, lang) };
      },
      generateBundle() {
        if (mode !== 'thunderbird' && siteUrl) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(siteUrl) });
        if (mode !== 'thunderbird' && siteUrl) {
          this.emitFile({ type: 'asset', fileName: '.well-known/index.php', source: securityPhp(siteUrl) });
          this.emitFile({ type: 'asset', fileName: '.well-known/.htaccess', source: SECURITY_HTACCESS });
        }
      },
      closeBundle() {
        const htaccess = resolve('dist/.htaccess');
        if (mode !== 'thunderbird' && existsSync(htaccess)) {
          const text = readFileSync(htaccess, 'utf8');
          if (!text.includes(CSP_HEADER_LINE)) throw new Error('public/.htaccess lacks the Content-Security-Policy line that the build fills in.');
          writeFileSync(htaccess, text.replace(CSP_HEADER_LINE, `Header always set Content-Security-Policy "${cspHeader()}"`));
        }
        // robots.txt comes from public/ without an address, so that copies of the code do not point to this site.
        const robots = resolve('dist/robots.txt');
        if (mode === 'thunderbird' || !siteUrl || !existsSync(robots)) return;
        const text = readFileSync(robots, 'utf8');
        if (!text.includes('Sitemap:')) writeFileSync(robots, `${text.trimEnd()}\n\nSitemap: ${siteUrl}sitemap.xml\n`);
      },
    },
    {
      name: 'csp-build-only',
      apply: 'build',
      transformIndexHtml: (_html, { path }) => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: cspFor(path, databaseOrigin) },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
};
});
