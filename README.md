# slagtech-agent-control

**Slag** is an executable quality and verification gate for AI-assisted software development. It helps teams catch fake functionality, dead controls, placeholder implementations, unsupported claims, missing requirements, and unverified builds before calling work complete.

It is designed to work alongside coding agents (including OpenCode, Claude Code, Cursor, Copilot, and other CLI/MCP-capable tools), but the audit and verification commands are useful in ordinary CI too.

Slag is a static-analysis and workflow aid, not a proof system: findings require human review, and a clean audit does not guarantee that software is secure or correct.

## Requirements

- Node.js 18.17 or newer
- npm, pnpm, Yarn, or Bun for project verification commands

## Install

```bash
npm install --save-dev slagtech-agent-control
```

Or run a command without adding a dependency:

```bash
npx --yes slagtech-agent-control@latest init
```

The package exposes both `slag` and `slagctl` executables.

## Quick start

```bash
# Create project-local config, facts, agent instructions, and CI integration
npx slag init

# Review requirements and unresolved facts
npx slag brief

# Run the static audit
npx slag audit

# Run configured build, typecheck, lint, and test commands
npx slag verify

# Enforce a clean audit and fresh verification evidence
npx slag gate
```

Use `slag --help` for the full command list. Most commands accept `--cwd <directory>`; machine-readable output is available with `--json`.

## How the gate works

1. **Project configuration** — reads `slag.config.json`, `slag.config.jsonc`, `.slagrc.json`, or `.slagrc.jsonc` from the project root. A `package.json#slag` object is also supported.
2. **Facts contract** — reads the configured facts file (normally `slag.facts.json`). Required facts that remain unknown or assumed can block a production gate.
3. **Static audit** — scans project files and applies configurable rules for placeholders, dead or fake wiring, risky patterns, unsupported claims, and quality issues.
4. **Verification** — runs the project's configured or detected commands and records evidence under `.slag/evidence.json`.
5. **Completion gate** — checks the audit, required facts, verification results, and whether evidence is stale relative to the scanned project.

The evidence directory is local build output and should not be committed. Add `.slag/` to `.gitignore`; `slag init` does this automatically.

## Project configuration

Keep `slag.config.json` and `slag.facts.json` in the consuming project. They are project-owned inputs, not package defaults and not bundled into the npm tarball.

A minimal configuration:

```json
{
  "$schema": "./slag.schema.json",
  "version": 1,
  "strictness": "standard",
  "mode": "auto",
  "factsFile": "slag.facts.json",
  "framework": "auto",
  "include": ["**/*"],
  "ignore": [],
  "commands": {
    "build": "npm run build",
    "typecheck": "npx --no-install tsc --noEmit",
    "lint": "npm run lint",
    "test": "npm test"
  },
  "capabilities": [],
  "limits": {},
  "verification": {
    "timeoutMs": 600000,
    "requireEvidence": true,
    "requiredCommands": ["build", "typecheck", "lint", "test"],
    "allowNoCommands": false
  }
}
```

Configuration reference: `slag.schema.json` (copied into a project by `slag init`). Facts schema: `slag.facts.schema.json`.

### Strictness and delivery mode

- `relaxed` — prototype-friendly; security findings remain important.
- `standard` — balanced default.
- `strict` — production-oriented checks.
- `mode: "auto"` — derives production/prototype mode from the facts contract.
- `mode: "production"` — enforces production completeness.
- `mode: "prototype"` — relaxes selected presentation rules, not security.

Rule severity can be overridden by rule ID using `"off"`, `"info"`, `"warn"`, `"error"`, `true`, or `false`.

## Commands

| Command | Purpose |
| --- | --- |
| `slag init` | Scaffold config, facts, agent adapters, and optional CI/hooks |
| `slag brief` | Show facts and questions that need user confirmation |
| `slag facts` | Print the current facts contract |
| `slag audit` | Run static checks; supports JSON, SARIF, and Markdown output |
| `slag verify` | Run configured checks and save evidence |
| `slag gate` | Enforce audit and fresh verification evidence |
| `slag rules` | List available rules |
| `slag explain <rule-id>` | Explain a rule |
| `slag mcp` | Start the MCP stdio server |
| `slag version` | Print the installed version |

## CI

After installing the package as a development dependency, a basic GitHub Actions job can run:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 20
    cache: npm
- run: npm ci
- run: npx slag verify
- run: npx slag gate
```

Configure the verification commands in the consuming repository. Slag does not assume every project has the same framework, build system, tests, deployment target, or business requirements.

## Agent integrations

`slag init` can install project-local instruction adapters and MCP configuration for supported coding tools. Review generated files before committing them. The MCP server communicates over stdio and does not require a hosted Slag service.

## Public API

The ESM entry point exports the core audit, configuration, file collection, rule catalog, and verification functions:

```js
import {
  auditProject,
  loadConfig,
  defaultConfig,
  collectFiles,
  RULES,
  ruleCatalog,
  runVerify,
  loadEvidence,
  readPackageJson
} from "slagtech-agent-control";

const loaded = await loadConfig(process.cwd());
const report = await auditProject({ loaded });
console.log(report.status, report.summary);
```

The API is ESM-first. CLI behavior is the most stable interface; exported internals may evolve while the package is pre-1.0.

## Privacy and safety

- Slag scans local project files; it does not upload source code to a Slag server.
- Environment files containing secrets are excluded from scanning by default.
- Verification commands execute in the project directory with the current user's permissions. Review configured commands before running them in CI or on an unfamiliar repository.
- Do not put credentials, tokens, private customer data, or secrets in facts/config files.
- Findings are heuristic and should be reviewed in context.

## Releasing

Because the package is not registered on npm yet, the first public release must be published once by a maintainer from an authenticated machine (`npm publish --access public`, after reviewing `npm pack --dry-run` and enabling npm account 2FA). After that first publish, add a GitHub Actions trusted publisher in the package's npm settings: GitHub user `geekhaus314`, repository `slagtech-agent-control`, workflow filename `npm-publish.yml`, and allow direct `npm publish`. The workflow then publishes matching `v<package-version>` tags using OIDC; Node 24 supplies the npm CLI version required for trusted publishing, and npm generates provenance automatically. No long-lived publish token is stored in GitHub Actions.

## License

MIT
