<?php
declare(strict_types=1);

// Sends the contact form to the operator. The spam protection is private/contact-guard.php, which keeps keyed hashes for up
// to a day. That file is shared with the owner's other sites: src/ContactGuard.php in ravenomaly-cms, change it only there.
// The operator's address is a setting: npm run deploy writes it from .env.local to private/contact.php.
// private/ sits next to this file, or outside the web root where private-dir.php names it.
define('PRIVATE_DIR', is_file(__DIR__ . '/private-dir.php') ? require __DIR__ . '/private-dir.php' : __DIR__ . '/private');
define('ADDRESS_FILE', PRIVATE_DIR . '/contact.php');
require PRIVATE_DIR . '/contact-guard.php';
require PRIVATE_DIR . '/smtp.php';
const MAX_MESSAGE_LENGTH = 5000;

function reply(array $answer): never
{
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode($answer);
    exit;
}

/** The page sends the form in the background and gets JSON. A page from before 0.5.83 that is still open gets the redirect. */
function finish(string $status): never
{
    if (($_SERVER['HTTP_ACCEPT'] ?? '') === 'application/json') {
        reply(['result' => $status]);
    }
    header('Location: imprint.html?contact=' . $status . '#contact', true, 303);
    exit;
}

function field(string $name): string
{
    $value = $_POST[$name] ?? '';
    return is_string($value) ? trim($value) : '';
}

function setting(string $key): mixed
{
    static $config = null;
    $config ??= is_file(ADDRESS_FILE) ? require ADDRESS_FILE : [];
    return is_array($config) ? ($config[$key] ?? null) : null;
}

function configuredAddress(string $key): ?string
{
    $address = setting($key);
    return is_string($address) && filter_var($address, FILTER_VALIDATE_EMAIL) !== false ? $address : null;
}

function operatorAddress(): ?string
{
    return configuredAddress('email');
}

// The sender, e.g. noreply@ of the site's own domain, so that the mail matches the domain's SPF and DKIM.
// Without it, the operator's address sends. Replies go to the writer through Reply-To.
function senderAddress(string $operator): string
{
    return configuredAddress('mail_from') ?? $operator;
}

/** With a mail login the server's answer decides whether the page says "sent". mail() only knows that the web server took it. */
function send(string $from, string $to, string $subject, string $body, array $headers): bool
{
    $server = setting('smtp');
    if (!is_array($server)) {
        return mail($to, $subject, $body, $headers, '-f' . $from);
    }
    smtpSend($server, $from, $to, $subject, $body, $headers);
    return true;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    exit;
}

// Only the imprint of this site may send the form, not a page elsewhere that makes its visitors send it.
// The browser sets Sec-Fetch-Site itself. Origin is often "null" here because of the no-referrer policy, so only a named foreign origin counts.
$fetchSite = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? '';
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$originHost = $origin === '' || $origin === 'null' ? null : parse_url($origin, PHP_URL_HOST);
$host = explode(':', $_SERVER['HTTP_HOST'] ?? '')[0];
if (($fetchSite !== '' && $fetchSite !== 'same-origin') || ($originHost !== null && $originHost !== $host)) {
    finish('failed');
}

set_exception_handler(function (Throwable $error): void {
    error_log('Contact form: ' . $error->getMessage());
    finish('failed');
});
// The site is in 23 languages, two of them in other scripts.
$guard = new Cms\ContactGuard(PRIVATE_DIR . '/contact.sqlite', ['smtwatcher.com'], scripts: ['Latin', 'Greek', 'Cyrillic']);
// The page asks for a form as soon as somebody starts to write, and solves its puzzle in the background.
if (field('want') === 'form') {
    reply(['form' => $guard->token(), 'bits' => $guard::BITS]);
}

// Bots fill the hidden field. They get the normal answer, so that they learn nothing.
if (field('website') !== '') {
    finish('sent');
}
$problem = $guard->check(field('form'), field('answer'));
if ($problem !== null) {
    finish($problem === 'expired' ? 'expired' : 'failed');
}

$name = preg_replace('/[\x00-\x1F\x7F]/u', ' ', field('name')) ?? '';
$email = field('email');
$message = field('message');
if (filter_var($email, FILTER_VALIDATE_EMAIL) === false || $message === '' || mb_strlen($message) > MAX_MESSAGE_LENGTH || mb_strlen($name) > 200) {
    finish('invalid');
}
$verdict = $guard->judge($name, $email, $message);
if ($verdict === 'campaign') {
    finish('sent');
}
// People may quote spam here, so nothing is refused for its words. It arrives with a mark and has a small limit of its own.
$suspicious = $verdict !== 'fine';
$operator = operatorAddress();
if ($operator === null) {
    finish('failed');
}

// The address was validated, which rules out line breaks in the header.
$sender = senderAddress($operator);
$headers = [
    'From' => 'SMT Watcher <' . $sender . '>',
    'Reply-To' => $email,
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=UTF-8',
    'Content-Transfer-Encoding' => 'quoted-printable',
];
// A translation error names the language and page, which the form takes from the page. Both are checked, as anyone can send them.
$subject = 'SMT Watcher contact form';
$details = '';
if (field('topic') === 'translation') {
    $lang = preg_match('/^[a-z]{2}$/', field('lang')) === 1 ? field('lang') : '?';
    $page = preg_match('/^[\w-]+\.html$/', field('page')) === 1 ? field('page') : '?';
    $subject = 'SMT Watcher translation error (' . $lang . ')';
    $details = 'Language: ' . $lang . "\nPage: " . $page . "\n";
}
$body = 'Name: ' . ($name === '' ? '-' : $name) . "\nE-Mail: " . $email . "\n" . $details . "\n" . $message . "\n";
// Spam filters take plain text in base64 for an attempt to hide it. The encoding keeps line breaks only as CRLF.
$encoded = quoted_printable_encode(preg_replace('/\r\n|\r|\n/', "\r\n", $body));
$result = $guard->deliver(field('form'), $email, $message, $suspicious, fn(): bool => send($sender, $operator, ($suspicious ? '[Spam?] ' : '') . $subject,
    $encoded, $headers));
finish($result === 'limit' ? 'busy' : $result);
