<!-- comins-reference:managed-start contract=v1.14 -->
# Comins Module AGENTS.md

## Common Policy

- Before changing this repository, read the canonical
  [Comins Contract v1.14](https://github.com/kim1124/comins-governance/blob/main/COMINS_CONTRACT.md)
  or, for explicitly approved local-only adoption, its matching version in the
  verified Governance checkout, once per run. For inspection-only work, load it only when a Contract stage
  is relevant. Stop if it is unavailable or its heading does not match this
  block's version. Governance is the only common-policy owner.
- Report an approved local-only revision as unpublished.
- Load the Contract's license, sensitive-data, or release policy only when its
  corresponding stage is triggered.
- Keep module API, implementation, performance, browser, and checker commands
  in `Module Guidance`; the module owns their CI implementation.
- For task models, read `.codex/agent-roles.md` only when needed.
<!-- comins-reference:managed-end -->

## Module Guidance

- The approved v1 scope provides sortable interactions for Vanilla JavaScript,
  React, Vue, and Svelte over one Vanilla TypeScript Core.
- The approved public package boundary has zero runtime dependencies;
  optional React, React DOM, Vue, and Svelte peers; and exact ESM exports `.`,
  `./core`, `./react`, `./vue`, `./svelte`, and `./styles.css`. New release
  versions, tags, and GitHub Releases remain separately maintainer-gated.
- The implemented public package boundary must validate with `npm run verify`.
  Release candidates must additionally pass the exact-artifact, consumer, and
  browser gates owned by this module.
- Follow [verification workflow](docs/verification/workflow.md) when changing
  build scripts, compiler configuration, dependencies, or verification fixtures.
  Before pushing those changes, run `npm ci --ignore-scripts` and `npm run verify`
  at the candidate commit in an isolated checkout without generated output or
  shared `node_modules`. Check artifact-dependent fixtures after the build.
- Direct drag verification must confirm the actual source area/item and live
  destination hit, then check the final order, termination reason and cleanup.
  An unchanged tree alone does not prove that cycle rejection ran. Keep public
  Playground evidence separate from fixture-only and native-device evidence.
- After a feature or verification PR merges, run the Contract's post-merge documentation follow-up without a separate request: update affected `README.md`, `docs/user/`, `docs/ko/`, `docs/guides/`, examples, and `CHANGELOG.md`, run `npm run check:docs`, and open a documentation PR. Merging and publishing still need maintainer approval.
