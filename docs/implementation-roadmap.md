# Implementation roadmap after 0.5.90

Starting point is website 0.5.90 and Thunderbird 0.5.72. Keep the [project principles and measurement history](roadmap.md) and [release policy](../AGENTS.md) in force. The numbers below identify planning milestones. Assign actual releases one patch at a time, keeping Thunderbird on its own sequence. A milestone can take several releases. This plan grants no release approval.

## Handoff for Codex and Claude

Codex starts with local measurement tooling in a separate change based on private `dev`. Keep the roadmap PR documentation-only. Before starting parallel work, check open PRs against `dev` and record the chosen milestone and scope in the implementation PR. Claude can review the split, look for regressions hidden by aggregate counts and propose synthetic counterexamples for the next milestone. Wait for a measured baseline before changing detection rules.

## First milestone · 0.5.91

1. Inventory the selected local sets by file count, exact duplicates, repeated Message-IDs and read failures. Keep all originals. A repeated ID may cover distinct messages.
2. Preserve the historical file split for comparison. Exclude groups touching previously read mail from the clean holdout. Report the overlap and remaining groups. Avoid calling this an independent validation set.
3. Compare a trusted Git baseline and the candidate on the same bytes per message. Report level changes, phishing flag changes and changes to findings by collection. Fail on missing inputs, unreadable files, stronger warnings on legitimate mail or lost detections on abuse samples. Gains cannot offset a regression on another message.
4. Prove the checks with synthetic fixtures and a local comparison against an unchanged baseline. Keep raw mail, paths, identifiers and per-message results out of Git, CI and published reports. Record aggregate counts, revision and coverage gaps with each rule change.

## Next steps

| Milestone | Work | Evidence needed before moving on |
| --- | --- | --- |
| 0.5.92 | Extend action-link analysis to lookalike domains and destinations embedded in redirect parameters. Decode locally with bounds on depth and size. | Cover DHL and BahnBonus lookalikes, genuine tracking links, international domains and malformed redirects. Explain which target caused concern. |
| 0.5.93 | Decode QR codes in embedded images on demand and pass results through the same URL checks. | Cover payment codes, tickets, plain text, oversized and corrupt images. Never fetch images or open targets. Measure memory and runtime. |
| 0.5.94 | Explain suspected fraud types and the evidence behind the assessment. | Show why a fake vehicle sale or dating lure was flagged. Test genuine offers and ambiguous messages. Preserve levels, uncertainty and accessible labels. |
| 0.6.0 | Group related messages locally within one batch using destination, text and contact signals. | Show supporting evidence and let users inspect individual messages. A shared host or newsletter service alone must not create a campaign or raise a warning. |
| 0.6.1 | Bring batch analysis to Thunderbird using the same core. | Verify selection, cancellation, progress, large folders and parity with website results in an isolated profile. No automatic reporting. |
| 0.7.0 | Add a guided response for people who already clicked, paid, shared credentials or opened an attachment. | Review each path and its official sources per country. Keep answers local and request no credentials or financial details. |
| 0.8.0 | Offer standalone URL and QR checks reusing the earlier modules. | Handle pasted text and local images without navigating. Clearly explain which email signals are unavailable. |
| 0.9.0 | Expand static attachment checks, starting with file type mismatches and links in documents. | Bound file size, recursion and processing time. Test benign, malformed, encrypted and unsupported samples. Never execute content. |
| 1.0.0 | Validate detection on independent, previously unseen collections from multiple providers and languages. | Freeze criteria before evaluation. Report false positives, missed cases, failures, duplicate handling, sample sizes and limits by source. Keep a fresh holdout for future tuning. |

## Checks for every implementation PR

- Add synthetic positive and negative cases. Run the local comparisons on available private and external collections. Document skipped sets and investigate every regression before merging.
- Keep analysis local and reports under user control. Reuse shared logic across the website and Thunderbird. Check both products when the shared core changes.
- For UI work, cover keyboard use, screen readers and all 23 languages. Load expensive optional features only when needed. Measure the effect on startup and large inputs.
- Update this handoff with the implementation PR, what was verified and what remains. Keep deployment and public synchronization separate from planning.

## Expansion ideas to evaluate later

Assess demand and permission boundaries for Outlook and mobile clients, then consider a self-hosted team edition. Preserve free local analysis. Decide on each platform separately after measuring the value of the shared core. Android builds require an explicit request.
