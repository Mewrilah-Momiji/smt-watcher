# Local mail comparison

Run on the PC with Node 26, Git, tar and the project dependencies installed. Use a trusted local Git revision as the baseline. The command runs code from that revision and the working tree with access to private mail. Keep it out of hosted CI.

Run both private collections with `npm run compare:mail -- --base origin/dev`. The default baseline is `HEAD`. Use a commit hash to repeat an earlier comparison. Add `--collections <root>` to include the eleven external collections listed in `scripts/compare-mail.mjs`, each under `<root>/<collection>/mails`. Apache and Princeton are treated as legitimate. The other external collections are abuse samples. Keep the selection the same when comparing results.

Optional local sets can be supplied with repeated `--extra-legitimate <folder>` or `--extra-abuse <folder>` arguments. Each folder is scanned recursively and assigned a numbered label. Report archives separately because they may duplicate standard collections.

The script loads the analysis core and data from Git into a temporary directory, builds them alongside the working copy and uses the same installed dependencies for both. It measures changes to the core and data. Dependency upgrades and differences in the website or Thunderbird interface need separate checks.

## Reading the results

Each selected folder must contain at least one .eml, .msg or .txt file. Each message is read once from disk and both versions receive separate copies of the same bytes. Only the baseline determines grouping. The script prints a revision summary and one JSON record per collection. Do not publish private paths or command histories.

- `before` and `after` count files by assessment level. The phishing flag is counted independently. `stronger`, `weaker`, `phishingAdded` and `phishingRemoved` compare individual files. A gain on another file cannot cancel a regression.
- `findingsChanged` counts messages with a changed set or multiplicity of finding codes and severities. Parameters and wording are excluded. `newWarnings` counts files with a newly present warning code.
- `exactDuplicates` counts extra copies with identical bytes. `repeatedIds` counts distinct Message-IDs occurring more than once in the collection. IDs are trimmed and case-sensitive. Missing IDs fall back to the file digest. Every file remains in the overall comparison.
- `historicalHeld` reproduces the original file split. `overlap` counts files excluded because the same group occurs on the development side in **any selected collection**. `heldFiles`, `heldGroups`, `heldBefore` and `heldAfter` describe the remaining subset. Group counts are per collection and may overlap across collections. Assessments are file counts. Only the private spam split records historical development practice. These partitions cannot establish independent validation or rule out similar campaigns.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | All selected files were analyzed with no regression under the checks below. Existing misclassifications can remain. |
| 1 | At least one read or analysis failed, a legitimate message gained a warning code, higher level or phishing flag, or an abuse sample lost a level or phishing flag. A file counts at most once towards regressions. |
| 2 | Setup failed, a selected collection was missing or empty, or a worker failed. Discard incomplete results. |

Use `npm test -- test/mailComparison.test.ts` for the synthetic checks without private data. For a control run compare an unchanged core against its own revision. All change counters should be zero. Review coverage and counts before relying on any comparison.

## Initial control run

The unchanged 0.5.90 core at `7f150ca` produced zero read errors and zero changes on 28,418 files in 13 collections, including 20,066 labeled legitimate. Across all selected collections the historical split selected 8,798 files. Grouping excluded 131 of them, leaving 8,667. In the private spam collection this reduced the subset from 221 files to 162 files in 149 groups. These counts describe the local inputs at the time of the run. They are not fixed thresholds or estimates of real-world accuracy.

## Domain and action links · milestone 0.5.92

Compared with `763e9aa`, the shared core processed the same 28,418 files plus 5,511 archive files in three optional sets. Of the archive files, 1,872 were labeled legitimate. The combined 33,929 files had 30,701 distinct byte sequences. The archive sets contributed 2,288 additional byte sequences.

No read errors, new warnings, changes to finding codes or severities, assessment level changes or phishing flag changes occurred in any set. No additional abuse samples were detected in these collections. The new positive examples are synthetic tests in `test/actionTargets.test.ts`. They cover lookalikes, nested destinations, public hosting and recipient-specific account links.
