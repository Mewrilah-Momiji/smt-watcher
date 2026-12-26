"""Run with python .github/tests/contact.py and PHP CLI with mbstring and SQLite."""
from pathlib import Path
import base64
import hashlib
import hmac
import json
import os
import quopri
import shutil
import socketserver
import sqlite3
import ssl
import subprocess
import tempfile
import threading
import time

root = Path(__file__).resolve().parents[2]
# Without checkdnsrr, the check needs no network and skips the sender's domain.
php = [shutil.which("php") or "php", "-d", "disable_functions=mail,checkdnsrr"]
modules = subprocess.check_output(php + ["-m"], text=True)
for extension in ("mbstring", "openssl", "pdo_sqlite"):
    if extension not in modules:
        php += ["-d", "extension_dir=" + str(Path(php[0]).parent / "ext"), "-d", "extension=" + extension]

# Every request runs in a separate process because the handler exits after responding.
mock = """<?php
if (function_exists('mail')) exit(2);
if (!function_exists('mail')) {
    function mail($to, $subject, $body, $headers, ...$args) {
        file_put_contents('mail.json', json_encode([$body, $headers]));
        echo "MAIL " . $subject . " ";
        return true;
    }
}
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['REMOTE_ADDR'] = '192.0.2.1';
$_SERVER['HTTP_ACCEPT'] = 'application/json';
$_POST = json_decode(stream_get_contents(STDIN), true);
require 'contact.php';
"""
with tempfile.TemporaryDirectory() as work:
    tmp = Path(work)
    (tmp / "private").mkdir()
    shutil.copy(root / "public/contact.php", tmp)
    shutil.copy(root / "public/private/contact-guard.php", tmp / "private")
    shutil.copy(root / "public/private/smtp.php", tmp / "private")
    (tmp / "private/contact.php").write_text("<?php return ['email'=>'owner@example.org'];")
    # In a file, as php -r does not call the exception handler.
    (tmp / "mock.php").write_text(mock)

    def post(**data):
        return subprocess.check_output(php + ["mock.php"], cwd=work, input=json.dumps(data).encode()).decode()

    assert json.loads(post(want="form"))["bits"] == 15
    db = sqlite3.connect(tmp / "private/contact.sqlite", isolation_level=None)
    key = db.execute("SELECT secret FROM keys").fetchone()[0].encode()
    serial = 0

    def form(age=10):
        """A form as the server signs it, opened some seconds ago"""
        global serial
        serial += 1
        number = f"{serial:024x}.{int(time.time()) - age}"
        return f"{number}.{hmac.new(key, f'form:{number}'.encode(), hashlib.sha256).hexdigest()}"

    def solve(number):
        answer = 0
        while int.from_bytes(hashlib.sha256(f"{number}:{answer}".encode()).digest()[:4], "big") >> 17:
            answer += 1
        return str(answer)

    def submit(message, fresh=True, **extra):
        if fresh:
            db.execute("DELETE FROM seen")
        number = extra.get("form") or form()
        data = dict(name="Test", email="test@example.org", message=message, website="", form=number, answer=solve(number))
        return post(**(data | extra))

    def count():
        return db.execute("SELECT COUNT(*) FROM seen").fetchone()[0]

    for spam in [
        "Hello http://smtwatcher.com,\nOur SEO services can help.",
        "Hi, HTTPS://WWW.smtwatcher.com/! Try our S\u200bEO action plan.",
        "Our SEO strategies can help. Send target keywords for a proposal.",
        "Register smtwatcher.com in Google’s Search Index. Add smtwatcher.com now: index.example",
    ]:
        assert submit(spam) == '{"result":"sent"}'
        assert count() == 0, "Filtered requests must not consume delivery quota"
    result = submit("Hello https://smtwatcher.com, I have a question about this project.")
    assert result == 'MAIL SMT Watcher contact form {"result":"sent"}', result
    assert "MAIL " in submit("Are SEO services relevant to this issue? See https://example.org/report.")

    # The text arrives as it was written, in short lines and not in base64.
    text = "Grüße = 100 %, Ελληνικά\r\n.\r\nFrom here on: " + "a long line " * 20 + "\nEnd"
    assert "MAIL " in submit(text)
    body, headers = json.loads((tmp / "mail.json").read_text(encoding="utf-8"))
    assert headers["Content-Transfer-Encoding"] == "quoted-printable"
    assert body.isascii() and "\n" not in body.replace("\r\n", "") and max(map(len, body.split("\r\n"))) <= 76, body
    assert quopri.decodestring(body.encode()).decode().replace("\r\n", "\n").endswith("\n\n" + text.replace("\r\n", "\n") + "\n"), body

    # Bots
    assert submit("Hello there", website="x") == '{"result":"sent"}'
    assert submit("Hello there", form="") == '{"result":"failed"}'
    assert submit("Hello there", answer="1x") == '{"result":"failed"}'
    assert submit("Hello there", form=form(age=1)) == '{"result":"failed"}'
    assert submit("Hello there", form=form(age=15000)) == '{"result":"expired"}'
    assert "MAIL [Spam?] " in submit("[url=x]Look[/url] at this")
    # People may quote spam here, so it arrives with a mark.
    assert "MAIL [Spam?] " in submit("Casino backlinks and guest posts, see https://a.example https://b.example https://c.example")
    assert "MAIL SMT Watcher translation error (bg) " in submit("Има грешка в текста на страницата", topic="translation", lang="bg")

    # The same text from another address is another visitor.
    assert "MAIL " in submit("Hello")
    assert submit("Hello", fresh=False, email="TEST@example.org") == '{"result":"sent"}'
    assert "MAIL " in submit("Hello", fresh=False, email="other@example.org")

    # Each form works once, each text arrives once per address, and one sender gets three messages an hour.
    number = form()
    assert "MAIL " in submit("The first message", form=number)
    assert submit("Another message", fresh=False, form=number) == '{"result":"expired"}'
    assert submit("The first  message", fresh=False) == '{"result":"sent"}'
    assert "MAIL " in submit("The second message", fresh=False)
    assert "MAIL " in submit("The third message", fresh=False)
    assert submit("The fourth message", fresh=False) == '{"result":"busy"}'

    # With a login, the mail goes to the mail server, and its answer decides what the page says.
    openssl = shutil.which("openssl")
    if openssl is None:
        print("No openssl for a test certificate, so the mail login is not tested.")
    else:
        cert, cert_key = tmp / "cert.pem", tmp / "key.pem"
        subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
                        "-addext", "subjectAltName=DNS:localhost", "-keyout", cert_key, "-out", cert], check=True, capture_output=True)
        password = "it's # a \\ secret"
        login = base64.b64encode(f"\0m0\0{password}".encode()).decode()
        refused = ""
        commands, mails = [], []

        class MailServer(socketserver.StreamRequestHandler):
            def answer(self, text):
                self.wfile.write(text.encode() + b"\r\n")

            def handle(self):
                self.answer("220-test\r\n220 ready")
                while line := self.rfile.readline().decode().rstrip("\r\n"):
                    commands.append(line)
                    if refused and line.startswith(refused):
                        self.answer("550 not wanted")
                    elif line.startswith("EHLO"):
                        self.answer("250-localhost\r\n250 AUTH PLAIN")
                    elif line.startswith("AUTH"):
                        self.answer("235 ok" if line == f"AUTH PLAIN {login}" else "535 wrong password")
                    elif line == "DATA":
                        self.answer("354 go on")
                        lines = []
                        while (part := self.rfile.readline()) != b".\r\n":
                            lines.append(part[1:] if part.startswith(b".") else part)
                        mails.append(b"".join(lines).decode("ascii"))
                        self.answer("554 looks like spam" if refused == "mail" else "250 taken")
                    elif line == "QUIT":
                        return
                    else:
                        self.answer("250 ok")

        class TlsServer(socketserver.ThreadingTCPServer):
            daemon_threads = True

            def get_request(self):
                connection, address = super().get_request()
                return tls.wrap_socket(connection, server_side=True), address

            def handle_error(self, request, client_address):
                pass

        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(cert, cert_key)
        trust = ["-d", f"openssl.cafile={cert}"]
        with TlsServer(("127.0.0.1", 0), MailServer) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            port = server.server_address[1]

            def configure(secret):
                quoted = secret.replace("\\", "\\\\").replace("'", "\\'")
                (tmp / "private/contact.php").write_text("<?php return ['email'=>'owner@example.org', 'mail_from'=>'noreply@example.org',"
                    f"'smtp'=>['host'=>'localhost', 'port'=>{port}, 'user'=>'m0', 'password'=>'{quoted}']];")

            configure(password)
            assert submit("Without a trusted certificate") == '{"result":"failed"}' and not commands
            php += trust
            text = ".\n..two dots\nGrüße"
            assert submit(text) == '{"result":"sent"}'
            head, body = mails[-1].split("\r\n\r\n", 1)
            assert "MAIL FROM:<noreply@example.org>" in commands and "RCPT TO:<owner@example.org>" in commands
            for line in ("To: owner@example.org", "Subject: SMT Watcher contact form", "From: SMT Watcher <noreply@example.org>", "Reply-To: test@example.org"):
                assert line in head.split("\r\n"), head
            assert "\r\nDate: " in "\r\n" + head and "\r\nMessage-ID: <" in head
            assert quopri.decodestring(body.encode()).decode().replace("\r\n", "\n").endswith("\n\n" + text + "\n"), body
            # A refused message is not counted, so that the visitor can try again.
            for refused in ("AUTH", "MAIL", "RCPT", "mail"):
                assert submit("Please try again") == '{"result":"failed"}', refused
                assert count() == 0
            refused = ""

            # The check before a deploy signs in and sends nothing.
            def check_login(secret):
                script = "import(process.argv[1]).then((m) => m.checkSmtpLogin(JSON.parse(process.argv[2]))).catch((e) => { console.log(e.message); process.exitCode = 1; })"
                return subprocess.run(["node", "-e", script, (root / "scripts/smtp.mjs").as_uri(),
                    json.dumps(dict(host="localhost", port=port, user="m0", password=secret))],
                    env=os.environ | {"NODE_EXTRA_CA_CERTS": str(cert)}, capture_output=True, text=True)

            before = len(mails)
            good, bad = check_login(password), check_login("wrong")
            assert good.returncode == 0, good
            assert bad.returncode == 1 and "login refused with 535" in bad.stdout and "wrong" not in bad.stdout, bad
            assert len(mails) == before
            server.shutdown()
    db.close()

print("Contact form passed with mail disabled.")
