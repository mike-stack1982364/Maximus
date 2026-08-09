# Testing and release

## One-command gate

`pnpm validate` is the local and continuous-integration release gate. It runs formatting checks, lint, strict TypeScript, tests, the 120-match asserted tournament, and the production build.

No release should bypass a failing gate by removing a test, lowering a threshold without evidence, changing a canonical hash without explanation, or excluding a failing match from the report.

## Test layers

| Layer              | Purpose                                                 |         Typical runtime |
| ------------------ | ------------------------------------------------------- | ----------------------: |
| Pure unit          | PRNG, integer math, reducers, validators                |            milliseconds |
| Property/invariant | generated command/state boundaries                      |                 seconds |
| Integration        | commands, combat, laws, save/restore                    |                 seconds |
| Determinism        | twin, replay and schedule equivalence                   |                 seconds |
| Balance smoke      | small multi-seed corpus in normal test suite            |                 bounded |
| PR tournament      | 120 complete matches via public API                     |         workflow budget |
| Nightly soak       | larger corpus, paired doctrines, replay sample          |                extended |
| Browser            | title-to-result, keyboard, save, offline, accessibility | workflow/browser budget |
| Human              | fun, clarity, strategy, accessibility                   |       milestone/release |

Ordinary unit tests should not run the full tournament. The test suite uses a smaller aggregate corpus; `simulate:ci` is a separate mandatory gate so failures produce a focused, retained report.

The release-boundary suite also treats commands as hostile transport data: it fuzzes the public enqueue boundary with 1,000 arbitrary JSON values, retains targeted malformed-envelope cases, and scans authoritative source for locale-sensitive comparison. A malformed command must return a bounded rejection result without throwing or mutating accepted-command state.

## Headless tournament

`tools/simulate.ts` must import only public APIs from `@axiarch/sim` and `@axiarch/protocol`. It may not reach into internal state to force completion or assign winners.

Example:

```bash
node --import tsx tools/simulate.ts \
  --matches 120 \
  --assert \
  --json simulation-results/ci.json
```

The report includes every executed match. An exception becomes a failed match record with its exact seed/config and error; it is never replaced with a synthetic result. Assert mode exits non-zero after writing the report so CI retains evidence.

Required coverage and checks:

- seeds, start slots, law packs and AI doctrine combinations;
- complete terminal state or explicit stalemate at cap;
- invariant count and no invariant failure;
- both-side wins in a sufficiently populated symmetric corpus;
- duration distribution and extreme short/long matches;
- resource/map sustainability metrics exposed by the API;
- deterministic rerun/replay sample;
- stable terminal hash for identical inputs;
- readable console summary plus optional JSON artifact.

## Pull-request CI

The CI workflow uses a frozen lockfile and pinned action revisions. Jobs have minimum permissions, explicit timeouts and concurrency cancellation. It runs on pull requests and pushes to the default branch.

Required checks:

1. formatting and lint;
2. strict typecheck;
3. unit/integration/determinism tests;
4. production build;
5. 120-match tournament with JSON artifact;
6. content/asset audit as those tools become runtime-enforced.

## Nightly soak

The scheduled workflow runs a larger tournament even when code is unchanged. This is valuable because the corpus can grow independently of PR turnaround.

It should:

- use a deterministic schedule anchor printed in the report;
- include fixed regression seeds plus rotating holdout seeds;
- run at least 480 matches by default;
- replay a meaningful sample;
- upload JSON even on assertion failure;
- create no issue automatically until flake/error triage policy is mature;
- retain artifacts long enough to compare release candidates.

## GitHub Pages deployment

Deployment runs only after validation on the default branch or by an explicit manual dispatch. The workflow:

1. installs from the frozen lockfile;
2. runs the full validation gate;
3. builds with the repository base path;
4. uploads only the compiled site artifact;
5. deploys through the protected `github-pages` environment.

The repository owner must enable Pages with **GitHub Actions** as the source. A failed deployment must not modify the last good Pages artifact.

## Release candidate checklist

### Correctness

- [ ] Clean clone passes `pnpm validate`.
- [ ] Canonical replay/save fixtures pass.
- [ ] Release tournament and nightly comparison are reviewed.
- [ ] No invariant, determinism or map-solvability failure is waived.
- [ ] Imported save/replay size and version limits are tested.

### Gameplay

- [ ] Title-to-victory/defeat loop works.
- [ ] AI obeys resources, fog and law evidence.
- [ ] Important causal effects are redundant and counterable.
- [ ] No single opening dominates the held-out seed corpus.
- [ ] Novice and experienced human gates are recorded separately.

### Platform

- [ ] Repository-base routing, worker and assets work on Pages.
- [ ] Initial load and offline relaunch are tested.
- [ ] Hidden-tab behavior pauses safely.
- [ ] Supported browser matrix completes a match.
- [ ] Keyboard, zoom, contrast, reduced motion and semantic UI checks pass.

### Supply chain and IP

- [ ] Dependencies and actions are reviewed and pinned.
- [ ] No secret or local path appears in the compiled artifact.
- [ ] Asset manifest and third-party notices are complete.
- [ ] Production source maps follow the documented policy.
- [ ] Original names, prose, UI and assets have been reviewed.

### Product copy

- [ ] No claim promises IQ gains, treatment or guaranteed transfer.
- [ ] Known platform and accessibility limitations are visible.
- [ ] Version and support route are shown; when runtime content becomes independently versioned, its fingerprint is shown too.

## Failure retention

For any simulation failure, retain:

- exact seed and config;
- engine/protocol/content version;
- doctrine and side assignment;
- first error or divergent tick;
- invariant name or both hashes;
- replay/command log when available;
- runner JSON and relevant workflow logs.

Minimized failures become permanent regression seeds. Do not retain sensitive local paths, credentials, or unrelated browser storage.
