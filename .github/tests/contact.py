"""Run with python .github/tests/contact.py and PHP CLI with mbstring."""
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
php = [shutil.which("php") or "php", "-d", "disable_functions=mail"]
if "mbstring" not in subprocess.check_output(php + ["-m"], text=True):
    php += ["-d", "extension_dir=" + str(Path(php[0]).parent / "ext"), "-d", "extension=mbstring"]

# Every request runs in a separate process because the handler exits after responding.
mock = """
if (function_exists('mail')) exit(2);
if (!function_exists('mail')) {
    function mail($to, $subject, ...$args) { echo "MAIL " . $subject; return true; }
}
$_SERVER['REQUEST_METHOD'] = 'POST';
$_POST = json_decode(stream_get_contents(STDIN), true);
require 'handler.php';
"""
with tempfile.TemporaryDirectory() as work:
    tmp = Path(work)
    code = (root / "public/contact.php").read_text(encoding="utf-8")
    private = tmp / "private"
    private.mkdir()
    shutil.copy(root / "public/private/common.php", private)
    (private / "lists.php").touch()
    (private / "contact.php").write_text("<?php return ['email'=>'owner@example.org'];")
    (tmp / "handler.php").write_text(code, encoding="utf-8")
    def submit(message, **extra):
        data = dict(name="Test", email="test@example.org", message=message, seconds="10", website="")
        data.update(extra)
        return subprocess.check_output(php + ["-d", "sys_temp_dir=.", "-r", mock],
                                       cwd=work, input=json.dumps(data).encode()).decode()

    initial = set(tmp.rglob("*"))
    for spam in [
        "Hello http://smtwatcher.com,\nOur SEO services can help.",
        "Hi, HTTPS://WWW.smtwatcher.com/! Try our S\u200bEO action plan.",
        "Our SEO strategies can help. Send target keywords for a proposal.",
        "Register smtwatcher.com in Google’s Search Index. Add smtwatcher.com now: index.example",
    ]:
        assert "MAIL " not in submit(spam)
    assert set(tmp.rglob("*")) == initial, "Filtered requests must not consume delivery quota"
    result = submit("Hello https://smtwatcher.com, I have a question about this project.")
    assert "MAIL " in result, result
    assert "MAIL " in submit("Are SEO services relevant to this issue? See https://example.org/report.")
    assert "translation error (de)" in submit("Typo in the imprint", topic="translation", lang="de")
print("Contact filter passed with mail disabled.")
