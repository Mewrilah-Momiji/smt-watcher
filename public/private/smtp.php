<?php
declare(strict_types=1);

/**
 * Hands one mail to the mail server with a login, over TLS from the start (port 465). Unlike mail(), the server's answer
 * is known: this returns only if it has taken the mail, and throws a RuntimeException otherwise.
 *
 * @param array{host: string, user: string, password: string, port?: int} $server
 * @param array<string, string> $headers without line breaks, the caller checks them. $body has CRLF line breaks and short ASCII lines.
 */
function smtpSend(#[\SensitiveParameter] array $server, string $from, string $to, string $subject, string $body, array $headers): void
{
    // A visitor waits for this, and the spam protection is locked meanwhile.
    $deadline = microtime(true) + 15;
    // PHP checks the certificate and the host name by default.
    $socket = @stream_socket_client('ssl://' . $server['host'] . ':' . ($server['port'] ?? 465), $code, $error, 10);
    if ($socket === false) {
        throw new RuntimeException('no connection to the mail server: ' . ($error !== '' ? $error : (error_get_last()['message'] ?? '')));
    }
    // $step names the command in the log, as the command itself may hold the password.
    $say = function (?string $line, string $expected, string $step) use ($socket, $deadline): void {
        for ($data = $line === null ? '' : $line . "\r\n"; $data !== ''; $data = substr($data, $written)) {
            $written = @fwrite($socket, $data);
            if ($written === false || $written === 0) throw new RuntimeException("connection lost at $step");
        }
        // An answer may have several lines, all but the last with a dash after the number.
        do {
            $left = (int) ceil($deadline - microtime(true));
            if ($left <= 0) throw new RuntimeException("no answer in time at $step");
            stream_set_timeout($socket, $left);
            $answer = fgets($socket, 2048);
            if ($answer === false) throw new RuntimeException("no answer at $step");
        } while (($answer[3] ?? '') === '-');
        if (!str_starts_with($answer, $expected)) {
            throw new RuntimeException("mail server refused $step: " . substr(preg_replace('/[^\x20-\x7E]+/', ' ', $answer), 0, 200));
        }
    };
    try {
        $domain = substr(strrchr($from, '@'), 1);
        $say(null, '220', 'connection');
        $say("EHLO $domain", '250', 'EHLO');
        $say('AUTH PLAIN ' . base64_encode("\0{$server['user']}\0{$server['password']}"), '235', 'login');
        $say("MAIL FROM:<$from>", '250', 'sender');
        $say("RCPT TO:<$to>", '25', 'recipient');
        $say('DATA', '354', 'DATA');
        $headers = ['Date' => date(DATE_RFC2822), 'Message-ID' => '<' . bin2hex(random_bytes(16)) . "@$domain>", 'To' => $to, 'Subject' => $subject] + $headers;
        $mail = '';
        foreach ($headers as $name => $value) $mail .= "$name: $value\r\n";
        // A line with a single dot ends the mail, so the server removes one dot from every line that starts with one.
        $say(preg_replace('/^\./m', '..', $mail . "\r\n" . rtrim($body, "\r\n")) . "\r\n.", '250', 'mail');
        // The mail is delivered now, whatever comes after.
        @fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}
