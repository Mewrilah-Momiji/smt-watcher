"""Run with python .github/tests/contact.py and PHP CLI with mbstring and SQLite."""
from pathlib import Path
import hashlib
import hmac
import json
import shutil
import sqlite3
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[2]
# Without checkdnsrr, the check needs no network and skips the sender's domain.
php = [shutil.which("php") or "php", "-d", "disable_functions=mail,checkdnsrr"]
modules = subprocess.check_output(php + ["-m"], text=True)
for extension in ("mbstring", "pdo_sqlite"):
    if extension not in modules:
        php += ["-d", "extension_dir=" + str(Path(php[0]).parent / "ext"), "-d", "extension=" + extension]

# Every request runs in a separate process because the handler exits after responding.
mock = """
if (function_exists('mail')) exit(2);
if (!function_exists('mail')) {
    function mail($to, $subject, ...$args) { echo "MAIL " . $subject . " "; return true; }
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
    (tmp / "private/contact.php").write_text("<?php return ['email'=>'owner@example.org'];")

    def post(**data):
        return subprocess.check_output(php + ["-r", mock], cwd=work, input=json.dumps(data).encode()).decode()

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

    # Each form works once, each text arrives once, and one sender gets three messages an hour.
    number = form()
    assert "MAIL " in submit("The first message", form=number)
    assert submit("Another message", fresh=False, form=number) == '{"result":"expired"}'
    assert submit("The first  message", fresh=False) == '{"result":"sent"}'
    assert "MAIL " in submit("The second message", fresh=False)
    assert "MAIL " in submit("The third message", fresh=False)
    assert submit("The fourth message", fresh=False) == '{"result":"busy"}'
    db.close()

print("Contact form passed with mail disabled.")
