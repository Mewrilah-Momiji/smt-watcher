# Local mail comparison

Run on the PC with Node 26, Git, tar and the project dependencies installed. Use a trusted local Git revision as the baseline. The command runs code from that revision and the working tree with access to private mail. Keep it out of hosted CI.

Run both private collections with `npm run compare:mail -- --base origin/dev`. The default baseline is `HEAD`. Use a commit hash to repeat an earlier comparison. Add `--collections <root>` to include the eleven external collections listed in `scripts/compare-mail.mjs`, each under `<root>/<collection>/mails`. Apache and Princeton are treated as legitimate. The other external collections are abuse samples. Keep the selection the same when comparing results.

Optional local sets can be supplied with repeated `--extra-legitimate <folder>` or `--extra-abuse <folder>` arguments. Each folder is scanned recursively and assigned a numbered label. Report archives separately because they may duplicate standard collections.

The script loads the analysis core and data from Git into a temporary directory, builds them alongside the working copy and uses the same installed dependencies for both. It measures changes to the core and data. Dependency upgrades and differences in the website or Thunderbird interface need separate checks.

## Reading the results

Each selected folder must contain at least one .eml, .msg or .txt file. Each message is read once from disk and both versions receive separate copies of the same bytes. Only the baseline determines grouping. The script prints a revision summary and one JSON record per collection. Do not publish private paths or command histories.

- `before` and `after` count files by assessment level. The phishing flag is counted independently. `stronger`, `weaker`, `phishingAdded` and `phishingRemoved` compare individual files. A gain on another file cannot cancel a regression.
- `findingsChanged` counts messages with a changed set or multiplicity of finding codes and severities. Parameters and wording are excluded. `newWarnings` counts files with a newly present warning code.
- `patterns` counts each possible fraud or spam pattern in the candidate. `patternAdded`, `patternRemoved` and `patternChanged` track new, removed and replaced labels per message. A new or replaced label on legitimate mail fails the comparison even if the warning level and findings are identical.
- `exactDuplicates` counts extra copies with identical bytes. `repeatedIds` counts distinct Message-IDs occurring more than once in the collection. IDs are trimmed and case-sensitive. Missing IDs fall back to the file digest. Every file remains in the overall comparison.
- `historicalHeld` reproduces the original file split. `overlap` counts files excluded because the same group occurs on the development side in **any selected collection**. `heldFiles`, `heldGroups`, `heldBefore` and `heldAfter` describe the remaining subset. Group counts are per collection and may overlap across collections. Assessments are file counts. Only the private spam split records historical development practice. These partitions cannot establish independent validation or rule out similar campaigns.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | All selected files were analyzed with no regression under the checks below. Existing misclassifications can remain. |
| 1 | At least one read or analysis failed, a legitimate message gained a warning code, higher level, phishing flag or new pattern label, or an abuse sample lost a level or phishing flag. With `--campaigns`, any grouped legitimate file also fails the run. Review the separate group counts alongside the per-file regressions. |
| 2 | Setup failed, a selected collection was missing or empty, or a worker failed. Discard incomplete results. |

Use `npm test -- test/mailComparison.test.ts` for the synthetic checks without private data. For a control run compare an unchanged core against its own revision. All change counters should be zero. Review coverage and counts before relying on any comparison.

## Initial control run

The unchanged 0.5.90 core at `7f150ca` produced zero read errors and zero changes on 28,418 files in 13 collections, including 20,066 labeled legitimate. Across all selected collections the historical split selected 8,798 files. Grouping excluded 131 of them, leaving 8,667. In the private spam collection this reduced the subset from 221 files to 162 files in 149 groups. These counts describe the local inputs at the time of the run. They are not fixed thresholds or estimates of real-world accuracy.

## Domain and action links · milestone 0.5.92

Compared with `763e9aa`, the shared core processed the same 28,418 files plus 5,511 archive files in three optional sets. Of the archive files, 1,872 were labeled legitimate. The combined 33,929 files had 30,701 distinct byte sequences. The archive sets contributed 2,288 additional byte sequences.

No read errors, new warnings, changes to finding codes or severities, assessment level changes or phishing flag changes occurred in any set. No additional abuse samples were detected in these collections. The new positive examples are synthetic tests in `test/actionTargets.test.ts`. They cover lookalikes, nested destinations, public hosting and recipient-specific account links.

## Optional QR checks · milestone 0.5.93

Pass `--qr` to exercise the optional scan on eligible messages in both revisions that support it. For the first comparison use `--base b1be536`, which predates QR scanning. The normal scan loads no QR decoder until requested. Website and Thunderbird use local browser bitmaps. The Node comparison uses pngjs and jpeg-js for rasterization and the same jsQR decoder and link checks as the browser. The browser tests use generated EML and MSG files and reject external requests.

The scan considers PNG and JPEG attachments and inline base64 image sources. It looks for one code per image. It checks up to 64 image headers and attempts to decode up to 12 images per email. Each needs at least 32 pixels on both sides, at most 2 MiB of compressed data and at most two million pixels. The combined budget is six million pixels. Remote images, other formats and QR codes inside documents are outside this scan.

Only complete HTTP or HTTPS addresses enter the link checks. Hosts are displayed locally as text. Raw QR data, query parameters and full addresses are excluded from the scan result. The comparison records aggregate counts only. Tickets, payment instructions and ordinary text do not trigger link checks. A failed or partial scan cannot establish that an image is safe.

With synthetic PNGs and a warm decoder, the median of five local Node scans was 10 ms for one 165 × 165 image, 51 ms for twelve such images and 69 ms for a 1056 × 1056 image. A separate single-image run at the larger size increased resident process memory by about 5 MiB from immediately before to immediately after scanning. These numbers include reparsing and exclude fixture creation. Memory deltas do not measure peak allocations. Browser and mail client performance may differ.

The comparison against `b1be536` took 195 seconds with eight workers. The 28,418 standard files included 309 eligible messages, 344 checked images and nine detected codes. Including the same 5,511 archive files as above raised coverage to 33,929 files, 537 eligible messages, 609 checked images and 12 detected codes. The 362 skipped image candidates were too small (170), over budget (46) or invalid or undecodable (146). Archive counts include duplicates.

All messages parsed successfully. Findings were unchanged across 21,938 files labeled legitimate, including archive copies. Three abuse samples gained additional findings. No message changed assessment level or phishing flag. This tests the supported images in these collections and does not establish a general QR detection rate.

## Possible fraud and spam patterns · milestone 0.5.94

The assessment now pairs one possible explanation with its supporting findings. No new score or finding is added. Conflicting explanations remain unclassified. Dating promotions retain their existing spam assessment without an automatic phishing flag.

The first comparison with `39bdb24` identified seven legitimate Princeton newsletters that would have received an advance-fee label from a large monetary promise alone. The revised explanation also requires a request to reply to a different free mailbox in the message or its reply address. The original findings and weights are unchanged.

Both with and without the optional QR scan, all 33,929 files parsed. None of the 21,938 legitimate files gained a pattern label. No finding codes, severities, assessment levels or phishing flags changed relative to the baseline in either run. Of 28,418 standard files, 191 abuse samples received a label. The 5,511 archive files contributed another 117 labeled samples and include duplicates.

| Possible pattern | Standard collections | Additional archives |
| --- | ---: | ---: |
| Account phishing | 108 | 53 |
| Extortion | 55 | 47 |
| Advance-fee scam | 16 | 7 |
| Liquidation sale | 4 | 2 |
| Gift with shipping fee | 3 | 3 |
| Payment request | 2 | 2 |
| Callback scam | 2 | 2 |
| Crypto recovery | 1 | 1 |

These are labels on existing findings. The collections do not provide verified ground truth for each subtype. Vehicle offers, dating spam, delivery charges, loyalty points and app installation were covered by synthetic cases only. The comparison uses counts and pattern identifiers and exports no evidence text.

## Local campaign grouping · milestone 0.6.0

The website groups only the current selection of up to 200 files. It keeps the original risk order and exports only visible rows when a filter is active. The grouping adds no finding, score or report field. It creates no history of senders or contacts across batches.

Candidates need an existing specific pattern or both the highest assessment level and a phishing flag. List headers, automatic responses and replies are excluded. The first 8,192 characters of the body supply up to 160 normalized words. Distinct sequences of three words must overlap by at least two thirds of their union for every pair in a group. At least eight such sequences and two different message identities are required. The identity is the trimmed Message-ID, falling back to the stored headers.

One shared contact or destination is also required. The check prefers a Bitcoin address in an extortion message, then a reply mailbox, then an international phone number in contact context, then the domain of a flagged action or a single external link domain. Common hosting, newsletter and short-link services are excluded as domain evidence. Contact previews are masked. Similarities are clues and do not establish that the messages have the same author.

Run `npm run compare:mail -- --base 1a68d3c --campaigns --collections <root>` with the same optional archive folders as before. Repeat with `--qr`. The workers send only hashes for text comparisons, identities and contacts, and suppress previews. The command prints aggregate counts. It checks the following selections separately.

- `standard` checks all standard collections together, excluding optional archives.
- `all` compares the entire selected inventory, including archives, across sources.
- `legitimateOnly` checks whether legitimate mail alone produces any groups.
- `batches` uses successive blocks of 200 in input order to reproduce the website limit. A possible campaign can appear in several blocks or be split across them.

The first three selections are offline stress tests. `legitimate` counts grouped files labeled legitimate, `mixed` counts groups containing both classes, and `byMatch` counts groups by the shared signal. An archive copy cannot establish a group by itself but can be a member of an existing group. Counts therefore include copies. Individual campaign membership has no independently verified ground truth in these collections.

The initial run grouped four files using a numeric domain suffix. Registrable-domain extraction can truncate IPv4 addresses to the last two components, so numeric endings were excluded from domain matching. This removed one group. The final runs with and without QR scanning agreed on every count below.

| Selection | Files | Possible groups | Grouped files | Legitimate files grouped |
| --- | ---: | ---: | ---: | ---: |
| Standard collections | 28,418 | 38 | 126 | 0 |
| All collections and archives together | 33,929 | 45 | 282 | 0 |
| Legitimate only | 21,938 | 0 | 0 | 0 |
| Blocks of up to 200 | 33,929 | 66 | 239 | 0 |

Across all files together, 24 groups shared a reply mailbox, 15 a destination domain, four a Bitcoin address and two a phone number. No group mixed legitimate and abuse samples. Both runs against `1a68d3c` had zero read errors and no changes to findings, assessment levels, phishing flags or pattern labels.

## Thunderbird batches

Add `--thunderbird --campaigns` to run contiguous selections of up to 200 files through the extension's sequential reader. Repeat with `--qr` for the optional image checks. A local stand-in for Thunderbird's `messages.getRaw` supplies EML files. The same iterator passes MSG and saved text to the shared parser in their original formats to avoid conversion differences. The comparison does not import private mail into a Thunderbird profile. Only the block counts represent selection-sized groups.

Against `70f9bd8`, both runs covered 33,929 files from 16 collections including archives, in 170 selections. There were no read errors or changes to findings, levels, phishing flags or pattern labels. Both runs reproduced 66 possible groups containing 239 files. No group included any of the 21,938 files labelled legitimate. Counts include duplicates.

The cumulative check with QR scanning against private `dev` at `7f150ca` also had no read errors and no changes on legitimate mail. Among 11,991 abuse files, 308 gained a pattern label and three had changed findings. No assessment level or phishing flag changed.

Separately, a temporary build ran offline in Thunderbird 162 with the extension's usual permissions. A separate test helper populated a fresh local folder with 205 synthetic messages and invoked the analysis handler for these selections.

- Three messages including two related requests produced one filter. Opening a result and returning preserved the two filtered rows.
- Selecting 205 messages showed 200 rows and signalled truncation.
- Stopping a 20-message selection after progress began kept the completed rows.
- Selecting one message opened its assessment directly. No report was sent.

For a release, also check the packaged extension through the Add-ons Manager and both toolbar buttons as described in the [release notes](roadmap.md).
