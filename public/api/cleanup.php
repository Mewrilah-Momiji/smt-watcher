<?php
declare(strict_types=1);

// private/ sits next to api/, or outside the web root where private-dir.php names it (written by scripts/deploy.mjs).
define('PRIVATE_DIR', is_file(__DIR__ . '/../private-dir.php') ? require __DIR__ . '/../private-dir.php' : __DIR__ . '/../private');
require PRIVATE_DIR . '/common.php';
require PRIVATE_DIR . '/contact-guard.php';

// Called every hour by a cron job of the host, so that hashes of addresses and the day key are gone in time even when
// nobody uses the page. It only deletes what is past its time and takes no input, so anyone may call it; a call within
// ten minutes of the last one does nothing.
const MIN_SECONDS_BETWEEN_RUNS = 600;

header('Cache-Control: no-store');
$lastRun = dirname(DATABASE_FILE) . '/last-cleanup';
if (is_file($lastRun) && filemtime($lastRun) > time() - MIN_SECONDS_BETWEEN_RUNS) {
    answer(200, 'skipped');
}
touch($lastRun);

discardOldDayKey();
// The contact form's counts from before 0.5.83
if (is_file(PRIVATE_DIR . '/contact-rate.json')) {
    unlink(PRIVATE_DIR . '/contact-rate.json');
}
try {
    (new Cms\ContactGuard(PRIVATE_DIR . '/contact.sqlite', []))->cleanUp();
} catch (Throwable) {
    answer(503, 'contact');
}
// Without a database there is nothing more to delete, and this must not create one.
if (!is_file(DATABASE_FILE)) {
    answer(200, 'cleaned');
}
$step = 'database-connect';
try {
    $db = openDatabase();
    $step = 'database-write';
    beginWriting($db);
    cleanUp($db);
    $db->exec('COMMIT');
} catch (Throwable) {
    answer(503, $step);
}
answer(200, 'cleaned');
