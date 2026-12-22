# Documentation Rules

| Doc | Location | Owner | Update when |
|---|---|---|---|
| PRD, stories, backlog, glossary | `docs/architecture/` | product-manager | requirements change |
| Design flows, tokens, component specs | `docs/architecture/MOBILE_APP_SPECIFICATION.md` | ui-ux-designer | UI changes |
| Architecture overview, module map, data model | `docs/architecture/` | system-architect / database-engineer | structure or schema changes |
| Decisions (ADR-style entries) | `docs/architecture/DECISIONS.md` | system-architect | a hard-to-reverse decision is made |
| API contracts | `docs/architecture/API_SPECIFICATION.md` | system-architect | an endpoint is added or changed |
| Test plans | `docs/architecture/TESTING_STRATEGY.md` | qa-engineer | a feature is planned |
| Reviews (security, code, database) | `docs/reviews/` (folder created by the first review) | reviewers | a review is performed |
| Runbooks | `docs/runbooks/` (folder created by the first runbook) | devops-engineer | infra or ops changes |
| Release notes | `CHANGELOG.md`, `docs/releases/` (created at the first release) | release workflow | each release |
| App setup | `backend/`, `mobile/`, `dashboard/` `README.md` | owning developer | setup changes |

Rules:
- Documentation changes ship in the same change as the code.
- Decision entries in `DECISIONS.md` use: ID (D-NN), decision, reason, source (Q-xx / C-xx), applied in. A separate ADR file (`docs/adr/NNNN-title.md`, format: Status, Context, Decision, Alternatives considered, Consequences) is added only when a decision needs more than a table entry. Create that folder at that time.
- Diagrams use Mermaid in Markdown, so they diff in Git.
- Code comments explain *why*, not *what*. Public services and exported utilities get TSDoc when their behaviour isn't obvious.
- OpenAPI (`@fastify/swagger`, dev only): every route declares `tags`, `summary`, its Zod `body`/`querystring`/`params`/`response` schemas, and `security` when protected. Property descriptions live in the Zod schemas (`.describe()`).
- `CHANGELOG.md` follows Keep a Changelog (https://keepachangelog.com/) with an `[Unreleased]` section.
- Never document a feature as done when it isn't implemented.
