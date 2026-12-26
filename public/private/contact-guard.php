<?php
declare(strict_types=1);

namespace Cms;

use PDO;

/**
 * Spam protection for a contact form: a signed form that works once and takes a few seconds, a puzzle that the browser
 * solves in the background, the text itself, and limits per sender and for everybody.
 *
 * This file stands alone, so that sites without this CMS use the same one (MuninKeep, SMT Watcher). Change it only in the
 * repository ravenomaly-cms and copy it. The site takes the fields, checks their format and writes the mail.
 *
 * What it keeps, for up to a day: keyed hashes of used forms, of connections, and of texts with their email address.
 * The key for all but the forms is random, new every day and then deleted.
 */
final class ContactGuard
{
    /** Leading zero bits that the puzzle's hash needs. One more doubles the work: 15 takes a phone a second or two. */
    public const BITS = 15;
    private const MIN_SECONDS = 3;
    private const MAX_SECONDS = 4 * 3600;
    /** Mails per hour and per day */
    private const FROM_ONE = [3, 6];
    private const FROM_ALL = [20, 40];
    /** Suspicious ones have a small budget of their own, so that they cannot use up the others'. */
    private const SUSPICIOUS = [3, 10];
    private const SUSPICIOUS_FROM = 3;
    private const ADVERTISING_FROM = 6;

    private ?PDO $db = null;
    /** @var array<string, string> */
    private array $keys = [];

    public function __construct(
        /** SQLite file in a folder that is closed to the web. It is created on first use. */
        private readonly string $file,
        /** @var string[] the site's own names, such as example.org. Pitches like to address them. */
        private readonly array $hosts,
        /** Look up whether the sender's domain exists */
        private readonly bool $checkDomains = true,
        /** @var string[] Unicode scripts that the site's visitors write in */
        private readonly array $scripts = ['Latin'],
    ) {
    }

    /** A new form's signed number */
    public function token(): string
    {
        $form = bin2hex(random_bytes(12)) . '.' . time();
        return $form . '.' . $this->hash('form', $form);
    }

    /** Null if the form is ours and its puzzle is solved, otherwise 'blocked', 'expired' or 'wait'. */
    public function check(string $form, string $answer): ?string
    {
        if (!preg_match('/^([0-9a-f]{24}\.(\d{10}))\.([0-9a-f]{64})$/D', $form, $part)
            || !hash_equals($this->hash('form', $part[1]), $part[3])) return 'blocked';
        $age = time() - (int) $part[2];
        if ($age > self::MAX_SECONDS) return 'expired';
        if ($age < self::MIN_SECONDS) return 'wait';
        return self::solves($form, $answer) ? null : 'blocked';
    }

    /** 'fine', 'suspicious', 'advertising', or 'campaign' for a mass mailing that is known word for word. */
    public function judge(string $name, string $email, string $message): string
    {
        if ($this->isCampaign($message)) return 'campaign';
        $score = $this->score($name, $email, $message);
        return $score >= self::ADVERTISING_FROM ? 'advertising' : ($score >= self::SUSPICIOUS_FROM ? 'suspicious' : 'fine');
    }

    /**
     * Counts a checked message and sends it with $mail, both or neither: 'sent', 'expired', 'limit' or 'failed'.
     *
     * @param \Closure(): bool $mail
     */
    public function deliver(string $form, string $email, string $message, bool $suspicious, \Closure $mail): string
    {
        // An email address has no line breaks, so the two cannot run into each other.
        $text = $this->hash('text', mb_strtolower($email) . "\n" . preg_replace('/[\s\p{Cf}]+/u', '', mb_strtolower($message)), true);
        $form = $this->hash('used', substr($form, 0, 35));
        $sender = $this->sender();
        $all = $suspicious ? 'suspicious' : 'all';
        // Checks, mail and counting belong together. If the mail fails, nothing counts.
        $db = $this->db();
        $db->exec('BEGIN IMMEDIATE');
        try {
            $this->deleteOld();
            // The same text from the same address again: a second click, or a bot. It has arrived once.
            // From another address it counts: two visitors may both just write "Hello".
            if ($this->seen($text, 86400) > 0) return $this->end('ROLLBACK', 'sent');
            if ($this->seen($form, 86400) > 0) return $this->end('ROLLBACK', 'expired');
            foreach ([[$sender, self::FROM_ONE], [$all, $suspicious ? self::SUSPICIOUS : self::FROM_ALL]] as [$what, [$hour, $day]]) {
                if ($this->seen($what, 3600) >= $hour || $this->seen($what, 86400) >= $day) return $this->end('ROLLBACK', 'limit');
            }
            $add = $db->prepare('INSERT INTO seen (what, at) VALUES (?, ?)');
            foreach ([$text, $form, $sender, $all] as $what) $add->execute([$what, time()]);
            return $mail() ? $this->end('COMMIT', 'sent') : $this->end('ROLLBACK', 'failed');
        } catch (\Throwable $e) {
            $this->end('ROLLBACK', '');
            throw $e;
        }
    }

    /** For a cron job, so that nothing waits for the next message to be deleted. */
    public function cleanUp(): void
    {
        if (is_file($this->file)) $this->deleteOld();
    }

    private function deleteOld(): void
    {
        $this->db()->prepare('DELETE FROM seen WHERE at <= ?')->execute([time() - 86400]);
        $this->db()->prepare('DELETE FROM day_keys WHERE day <> ?')->execute([date('Y-m-d')]);
    }

    private function end(string $how, string $result): string
    {
        $this->db()->exec($how);
        return $result;
    }

    private function seen(string $what, int $seconds): int
    {
        $query = $this->db()->prepare('SELECT COUNT(*) FROM seen WHERE what = ? AND at > ?');
        $query->execute([$what, time() - $seconds]);
        return (int) $query->fetchColumn();
    }

    /** One household or server: an IPv6 network of 64 bits counts as one address. */
    private function sender(): string
    {
        $address = (string) @inet_pton($_SERVER['REMOTE_ADDR'] ?? '');
        return $this->hash('sender', strlen($address) === 16 && !str_starts_with($address, str_repeat("\0", 10)) ? substr($address, 0, 8) : $address, true);
    }

    /** With the lasting key, or with the one of today for everything that comes from a person. */
    private function hash(string $use, string $value, bool $personal = false): string
    {
        $day = $personal ? date('Y-m-d') : '';
        if (!isset($this->keys[$day])) {
            [$table, $column, $row] = $personal ? ['day_keys', 'day', $day] : ['keys', 'id', 1];
            $read = $this->db()->prepare("SELECT secret FROM $table WHERE $column = ?");
            $read->execute([$row]);
            $key = $read->fetchColumn();
            if ($key === false) {
                // Two visitors at the same moment: the first key counts for both.
                $this->db()->prepare("INSERT OR IGNORE INTO $table VALUES (?, ?)")->execute([$row, bin2hex(random_bytes(32))]);
                $read->execute([$row]);
                $key = $read->fetchColumn();
            }
            $this->keys[$day] = $key;
        }
        return hash_hmac('sha256', "$use:$value", $this->keys[$day]);
    }

    private function db(): PDO
    {
        if ($this->db !== null) return $this->db;
        if (!is_dir(dirname($this->file))) @mkdir(dirname($this->file), 0700, true);
        $new = !is_file($this->file);
        $db = new PDO('sqlite:' . $this->file, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        if ($new) @chmod($this->file, 0600);
        $db->exec('PRAGMA busy_timeout=5000');
        // Deleted hashes are overwritten.
        $db->exec('PRAGMA secure_delete=ON');
        $db->exec('CREATE TABLE IF NOT EXISTS seen (what TEXT NOT NULL, at INTEGER NOT NULL)');
        $db->exec('CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY CHECK (id = 1), secret TEXT NOT NULL)');
        $db->exec('CREATE TABLE IF NOT EXISTS day_keys (day TEXT PRIMARY KEY, secret TEXT NOT NULL)');
        return $this->db = $db;
    }

    /** The browser looks for a number that makes the hash start with enough zero bits. */
    private static function solves(string $form, string $answer): bool
    {
        if (!preg_match('/^\d{1,9}$/D', $answer)) return false;
        return unpack('N', hash('sha256', "$form:$answer", true))[1] >> (32 - self::BITS) === 0;
    }

    /** Known mass mailings to website owners: combinations, never a sender or a link alone. */
    private function isCampaign(string $message): bool
    {
        $text = preg_replace('/\s+/u', ' ', str_replace('’', "'", preg_replace('/\p{Cf}/u', '', $message)));
        $site = '(?:https?://)?(?:www\.)?(?:' . implode('|', array_map(fn(string $host): string => preg_quote($host, '~'), $this->hosts)) . ')\b';
        // Search indexing pitches followed by a submission address
        if (preg_match("~\bregister $site/? (?:in|with|on) (?:google's |the )?search (?:index|engines?)\b~i", $text)
            && preg_match("~\b(?:submit|add|register) $site/? (?:here|now) *: *(?:https?://)?[a-z0-9.-]+\.[a-z]{2,}\b~i", $text)) {
            return true;
        }
        $addressed = preg_match("~\A(?:hello|hi|dear)[, ]+{$site}/?(?:[,! ]|$)~i", $text);
        $keywords = preg_match('~\btarget keywords\b.{0,100}\bproposal\b~i', $text);
        $sales = preg_match('~\b(?:seo (?:action plan|packages|services|strategies|plan)|online seo consultant|google 1st page|top google rankings)\b~i', $text);
        return $sales && ($addressed || $keywords);
    }

    /** How much a message looks like advertising. One sign alone is never enough. */
    private function score(string $name, string $email, string $message): int
    {
        $text = preg_replace('/\p{Cf}/u', '', $message);
        $score = 0;
        $links = preg_match_all('~https?://|\bwww\.~i', $text);
        $score += match (true) { $links >= 5 => 3, $links >= 3 => 2, $links >= 1 => 1, default => 0 };
        if (preg_match('~\[/?(?:url|link)\b|<a\s[^>]*href~i', $text)) $score += 3;
        if (preg_match('~https?://|www\.|\.(?:com|net|org|ru|xyz|top|shop|site|online)\b~i', $name)) $score += 3;
        if (preg_match('~\b(?:bit\.ly|tinyurl\.com|t\.me|wa\.me|cutt\.ly|is\.gd|goo\.su|telegra\.ph)/~i', $text)) $score += 2;
        $phrases = preg_match_all('~\b(?:
            backlinks?|guest\ posts?|domain\ authority|link\ building|(?:first|1st)\ page\ of\ google|google\ rankings?|rank\ (?:higher|on\ google)
            |(?:more|increase|boost)\ (?:your\ )?(?:website\ |organic\ )?(?:traffic|sales|leads)|seo\ (?:audit|agency|company|expert|service|services|packages?)
            |web\ ?(?:site)?\ (?:design|redesign|development)\ (?:services?|company|agency)|explainer\ videos?|virtual\ assistants?|business\ (?:loans?|funding)
            |casinos?|online\ betting|viagra|cialis|crypto\ (?:investments?|trading)|bitcoin\ (?:investments?|mixer)|passive\ income|email\ lists?|unsubscribe|opt[ -]out
            |suchmaschinenoptimierung|besseres?\ (?:google-)?ranking|auf\ seite\ (?:1|eins)\ (?:bei|von)\ google|mehr\ (?:besucher|kunden)\ (?:auf|für)\ (?:ihre|deine)
        )\b~xiu', $text);
        $score += match (true) { $phrases >= 3 => 5, $phrases === 2 => 3, default => $phrases };
        // Mostly a script that the site's visitors do not write in
        $letters = preg_match_all('/\p{L}/u', $text);
        if ($letters > 0 && preg_match_all('/[' . implode('', array_map(fn(string $script): string => '\p{' . $script . '}', $this->scripts)) . ']/u', $text) < $letters / 2) $score += 3;
        // An address that cannot get an answer
        $domain = substr(strrchr($email, '@'), 1);
        if ($this->checkDomains && function_exists('checkdnsrr') && !checkdnsrr("$domain.", 'MX') && !checkdnsrr("$domain.", 'A') && !checkdnsrr("$domain.", 'AAAA')) $score += 3;
        return $score;
    }
}
