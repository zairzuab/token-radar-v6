# SIGNAL / Launch Radar — radar-6 experimental audit

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zairzuab/token-radar-v6/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zairzuab/token-radar-v6/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

V6 build for token-radar-01, starting from the entrant's own V5 code. It uses the closest spec found in a 90-spec search (logistic odds on TVL, tracking age and 7-day growth) with the V5 value model. V6 does NOT meet the CV metric gate, the top-ten composition target or the FARM-count target; see VALIDATION_REPORT.md for the honest numbers. This repository is the entrant's V6 submission (4th entry; under Force_Last it replaces V5). No judge score yet; no paid-place claim.

## Run offline

Requires Node 22.18+ (standard library only). No install, framework, build or network requests.

    MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/kit/input/snapshot.json

Open out/dashboard/index.html directly in Chrome. The program reads the snapshot and its own local source assets; it writes only within MAKEFUN_OUTPUT_DIR (default /output). It never chmods, removes, renames or recreates an existing output mount. Clean output trees are recommended; unrelated stale files are not deleted. --input also accepts a directory. --preview writes a capture-ready dashboard without requiring screenshots or creating a dossier. --validate-only reruns the two repeated holdouts into validation-fresh.json without bootstrapping or loading previous fitted results.

The final run writes board.json, data.js, validation.json, dashboard/ (including computed evidence.txt), screenshots/, and the exact vendor buildDossier result. The starting code was copied from this entrant's V5. This build adds lib/v6build.ts (closest-spec odds refit) and the two search-record files; the rest is inherited V5 code. No claim of newly authoring the inherited code is made. vendor/makefun-board.ts remains unchanged.

## What it claims, and what it does not

198 candidates, including all 40 watchlist records; all 758 snapshot rows reconciled. Logistic odds train on 518 peers (327 token-recorded + 191 candidates) in the recorded-plus-ranked-dated population. Terms: ln TVL, tracking age, and 7-day growth. Value uses 94 clean positive-cap comps, retaining ln TVL, ln(1+chains), and (ln TVL−18)^2. Category multiples remain a cross-check, not a ranking driver.

Ranking=max(1,round(value-if-launched × p365)). Logistic q estimates snapshot token status; p365=1−(1−q)^(365/max(1,tracking age)), with missing age=365, is a constant-hazard scenario. The snapshot has NO token event dates; tracking start is neither issuance nor founding. Young ages can amplify moderate q into extreme p365. Brier/AUC validate status only, not future issuance. CV selection reuses folds; walk-forward uses final-snapshot features across tracking cohorts, not historical observations. Walk odds and band coverage remain weak, and value CV miss ×2.97/×3.09 misses the ×2.6 target. No judge score or paid place is claimed.

Farm net/hour is an explicit scenario: $5,000 ticket, 7% farmer pool, 12 weeks, 4% annual carry, $25/hour wage threshold. Gross=implied value × pool share × ticket/(TVL+ticket); subtract gas and carry, then divide by active hours. Probability is discounted ONCE, not twice. FARM means ≥$25/hour; THIN means positive net below that wage; SKIP means non-positive net. The sandbox changes ticket/share/weeks locally. Unknown eligibility, distribution, losses, slippage and taxes prevent interpreting this as personal expected income. Seven-step research plans separately show illustrative costs and time, not verified protocol requirements.

Search, category/chain filters, six sort modes, token-status tabs, watchlist-only, excluded records, Compare-3, What-If and scatter work offline. Hash state is shareable. Browser refit genuinely reruns preprocessing and both selected fits, checking all 198 ranks/whole-dollar values; selection, validation, bands and plans remain frozen. OOF-calibrated cap bands use 94 unique clean comps with separate nested-CV, training-only walk and retrospective-replay coverage labels. Nominal 50/80% are calibration targets, not guarantees. Fixed-seed bootstrap rank bands describe fitting instability, not forecast coverage; wide bands remain a limitation.

## Verification

Read VALIDATION_REPORT.md for measured fits, null comparisons, full accounting, candidate-set sensitivity, two-run hashes, screenshots, kit-check scope and limitations. verify.ts checks the seven public artifact gates and replays stored held-out predictions. The sealed scorer and AI judge are not published in this kit; a local pre-submit check cannot establish a development judge score.

MIT license.
