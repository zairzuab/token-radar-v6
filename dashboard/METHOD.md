Token Radar V6 / closest-spec board

A 90-spec search (68 odds trials across four populations, 22 value trials, 6 hybrids) retained nothing: no spec passed the joint metric + audit-rank gates. The displayed board uses the closest spec — logistic tvl+age+growth on recorded-plus-ranked-dated (n=518) — chosen for leader-like composition, not for passing the metric gate. It is not a metric winner and not a submission recommendation on metrics alone.

Ranking: round(value if launched × p365), minimum one dollar. Value fits log circulating market cap on log TVL, log(1+chains), and (log TVL−18)^2, using 94 clean comps. Six product categories are excluded: Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX. Category multiples are cross-checks only.

Logistic q fits snapshot token-record status on 614 peers. Inputs are tracking age, TVL, growth, category token share, chain count and a name-family heuristic. All fitted normalizations and label aggregates use training rows only; category/family training encodings omit the row itself. No watchlist predictor or identity override. p365 = 1−(1−q)^(365/max(1,tracking age)); missing age=365. This constant-hazard scenario is not validated future issuance. There are no token dates. Young tracking ages amplify q.

Search record: 68 odds trials across four populations and 22 value trials (attempt-3 ablation 20+12, resume2 new search 48+10), plus 6 hybrids. None retained. The closest spec's CV (AUC 0.754/0.762, Brier 0.197/0.194) fails the metric gate (AUC ≥0.80, Brier ≤0.18); its walk AUC is 0.472/0.551. The H6 ensemble beats V5 on CV metrics (AUC 0.859, Brier 0.150) but ranks only 2/6 audit protocols in the top 20. Trial predictions, coefficients and separate gate flags are embedded in data.js; compact evidence is in evidence.txt. Selection reuses CV/cohort diagnostics and is not external validation.

Ranges use two-repeat OOF residual quantiles. Nested CV and training-only OOF cohort coverage are reported separately from calibration/replay. Chronological cohorts use tracking-start dates and present-day features, not historical observations. Bootstrap rank bands measure fit instability, not future rank coverage.

Farm sandbox: $5,000 ticket, 7% distribution pool, 12 weeks, 4% annual carry, $25/hour wage. Gross = implied value × pool × ticket/(TVL+ticket). Gas = (Ethereum present?$12:$2) × (2+weeks); hours = (50+10×weeks)/60. FARM ≥$25/hour, THIN positive below wage, SKIP non-positive. Eligibility, allocations, distributions, losses, slippage and taxes are unknown. Seven-step plans are separate illustrative research budgets, not verified protocol instructions.

This build is not a submission recommendation. Read the repository's VALIDATION_REPORT.md for unmet targets and validation scope.
