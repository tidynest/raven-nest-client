# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Versions match raven-nest-mcp exactly: client `X.Y.Z` is released together
with server `X.Y.Z`. A client-only fix waits for the next server version.

## [Unreleased]

Client-side improvements, released with the next server version in lockstep.
Tool count unchanged at 46 (49 on the development server).

### Added
- Every failure now prints a "How to fix" line after the error. The hint is chosen by the words in the message, not a fixed tool list, so it keeps working as the server grows tools. It covers an unknown tool, an out-of-scope target, a disabled tool, a missing or unknown field, a bad value, a timeout, a path the server cannot read, and a connection that never started. Lives in `src/cli-errors.ts`, covered by `src/cli-errors.test.ts`.
- `bun run check` runs the type check and the server-free tests, the same set CI runs. `bun run typecheck` runs the type check on its own.
- `.env.example` documents every setting the client reads: `RAVEN_SERVER`, `RAVEN_CONFIG`, `RUST_LOG` and `NO_COLOR`.

### Changed
- Standard output now carries only the tool's own result. The connection banner, progress and timing moved to standard error, so `call TOOL > out` captures just the result.
- The client starts the server quietly by default (`RUST_LOG=warn,rmcp::service=error`), so a result is no longer buried under startup and per-request logs. An explicit `RUST_LOG` still wins; set `RUST_LOG=info` for the full logs.
- The `recon`, `web` and `smb` chains share one stage runner, so a failed stage prints the same error and fix hint in all three.

### Fixed
- The interactive prompt hung at end of input, whether from a piped command list or Ctrl-D, and left the server running. It now exits cleanly when stdin closes.

## [0.5.1] - 2026-12-25

Tracks raven-nest-mcp 0.5.1. Two new chain commands, `web` and `smb`, run a
fixed sequence of tools against a target with no model in the loop. `call
save_finding` takes the extra text fields the server offers, and several
one-shot and Docker exit bugs are fixed. Tool count unchanged at 46.

### Added
- `web` and `smb` run a fixed sequence of tools against one target in a single command. `web` fingerprints with whatweb, crawls with katana and runs a nuclei scan; `smb` enumerates with enum4linux_ng and, with a login, runs one read-only netexec action. No model drives the chain.
- `call save_finding` accepts configured text fields as a JSON object. `describe` explains the template, evidence and report rules when the server supports them.

### Changed
- A field that takes true or false rejects any other value. Anything but
  `true` used to become false, so `verify=yes` ran with the check off.
- `cvss` must be a number from 0 to 10. An empty `cvss=` is an error too.
- `--help`, `help`, `describe` and every usage line use plain words and
  complete examples, without `<...>`, `[...]` or `|`. `scan launch` and
  `recon` say what to type and what they do.
- The README is a short start page. Setup, commands and development moved
  to `docs/SETUP.md`, `docs/COMMANDS.md` and `docs/DEVELOPMENT.md`.

### Fixed
- One-shot commands and `quit` hung when the server ran in Docker without
  `--init`, and left the container running. The client now closes the
  server's input and waits for it to exit. It stops a server that is still
  running after 1.5 seconds.
- A one-shot command with a typo, a missing tool name or a field without `=`
  exits with 2. The first two exited with 0, and the field was ignored.
- `describe` with an unknown tool exits with 1. It exited with 0.
- A request fails at once when the server has exited. It used to wait for
  the full timeout of 610 seconds.

## [0.5.0] - 2026-12-04

Tracks raven-nest-mcp 0.5.0, which asks a person before `msf_exploit` runs.
The client answers that question from the terminal and speaks the newer
MCP protocol versions. Tool count unchanged at 46.

### Added
- The client announces MCP form elicitation and answers a server's
  `elicitation/create` request. It prints the question and reads a yes or
  no from the terminal. A form with anything but one yes-or-no field is
  declined, and so is every request when there is no terminal. This is the
  client half of the human approval for `msf_exploit` in raven-nest-mcp
  issue 32. Servers from 0.5.0 send the request. (#10)

### Fixed
- A request from the server was matched against the client's own pending
  requests by id. The two sides count ids separately, so a server request
  could be taken for the answer to a tool call. Server requests are now
  answered, with a method-not-found error for one the client does not
  implement, and `ping` gets its empty reply.

### Changed
- The handshake offers MCP protocol `2025-11-25` and accepts `2025-06-18`
  or `2025-03-26` from an older server. Before, the client offered
  `2025-03-26` and refused anything else. `2026-07-28` is not offered: it
  replaces the handshake itself and needs its own change. (#11)

## [0.4.4] - 2026-12-04

Tracks raven-nest-mcp 0.4.4, which reports a scan that never started as an
error. The client now shows such a result as a failure and waits as long as
the server does. Tool count unchanged at 46.

### Fixed
- `call` printed a failed tool call like a successful one. A result the
  server flags with `isError` now goes to stderr as a failure, and the CLI
  exits non-zero, as it now does for any other error too. (#8)
- `recon` threw when its nmap stage failed. It prints the reason and stops.
  Servers from 0.4.4 flag a scan that never ran as an error, so this case
  now comes up.
- Requests gave up after 120 seconds while the server allows a tool 600,
  and the comment said the two matched. The default is 610 seconds, and a
  request that times out sends the server `notifications/cancelled`. (#9)

### Changed
- Without `RAVEN_SERVER` the client also looks for `raven-server` on `PATH`
  and in `$CARGO_TARGET_DIR/release/`, after the sibling checkout, and the
  not-found error lists every place it tried. (#13)
- README and architecture notes describe the config the image has shipped
  since server 0.4.3.
- CI runs the type check and the server-free tests on every pull request,
  and a pushed `vX.Y.Z` tag creates the GitHub release from this file. (#12)

## [0.4.3] - 2026-11-28

Tracks raven-nest-mcp 0.4.3, which refuses to start on a config path that
does not exist. The client no longer passes it one. Tool count unchanged at 46.

### Fixed
- The client no longer hands the server a `RAVEN_CONFIG` that points at a
  missing file. For a local binary it guesses the server project's
  `config/default.toml` from the binary path, and it used to pass that guess
  on without checking. Servers after 0.4.2 refuse to start on a `RAVEN_CONFIG`
  that names a missing file, so a binary outside a checkout, or one built to
  a shared `CARGO_TARGET_DIR`, would not have started. The guess is now
  passed only when the file exists. An explicit `RAVEN_CONFIG` is passed on
  as before. Covered by `src/config.test.ts`.
- `bunx tsc --noEmit` passes again. `scripts/gen-badges.test.ts` read two
  array elements that the compiler could not prove were there. The test now
  checks that the badge has exactly two segments before adding them up.

### Documentation
- The README and `docs/architecture.md` said the Docker image uses a config
  baked into it. The image has no config where the server looks, so it runs
  on built-in defaults. Both now say so, and describe the server's config
  lookup order.
- The README and `docs/architecture.md` no longer state exact test counts.
  They went out of date with every test added.

## [0.4.2] - 2026-11-26

Tracks raven-nest-mcp 0.4.2, which clears RustSec advisories, moves to
rmcp 3.11.0 and replaces chrono. Tool count unchanged at 46.

### Fixed
- Progress output works again. The server stopped sending
  `notifications/message` in 0.4.1 and now sends `notifications/progress`,
  and only for a call that carries a `progressToken`. The client sent no
  token and listened for the old method, so `[progress]` lines never printed
  and a scan longer than the request timeout was cut off. `callTool` now
  sends a token with every call and the handler reads `params.message`.
  Covered by `src/client/progress.test.ts`, which runs against a scripted
  server and needs no Rust build.
- Two integration tests match the current server again. The handshake test
  expects the registry name, `io.github.tidynest/raven-nest-mcp`. The
  missing-parameter test expects a tool error with `isError: true`, which is
  how the server has reported a malformed argument since its move to rmcp
  2.x, where the test still waited for a thrown JSON-RPC error.

### Changed
- README: the tool list names all 46 tools, the E2E instructions use a
  container name that is not specific to one machine, and the file table no
  longer lists `src/types/scan.ts`, which was removed earlier.

## [0.4.1] - 2026-09-21

Lockstep release tracking raven-nest-mcp 0.4.1. No client-side changes:
the server migrated rmcp from the exact 1.7.0 pin to 2.2.0, clearing
three rmcp advisories (GHSA-9pj6-vhgr-3mwh, GHSA-33f5-2c5q-wgwj,
GHSA-9g45-5xwm-f3wc), none reachable in a stdio build. The server also
stopped advertising MCP logging (deprecated by SEP-2577); its in-flight
ticker now sends progress notifications when the client supplies a
`progressToken`. The client relies on neither. Tool count unchanged at 46.

## [0.4.0] - 2026-09-21

Lockstep release tracking raven-nest-mcp 0.4.0. No client-side changes needed:
tools are discovered dynamically via `tools/list` and the client reads the text
output the server already returns.

Server-side additions: background scan persistence (terminal scans survive a
server restart) and per-target rate limiting (`per_target_min_gap_ms`).
Dependency fixes: `rmcp` pinned to 1.7.0 after a broken 2.0.0 bump, and `rustls`
bumped to 0.23.45 to clear RUSTSEC-2026-0285. Tool count unchanged at 46.

## [0.3.0] - 2026-08-31

Lockstep release tracking raven-nest-mcp 0.3.0. No client-side changes needed:
tools are discovered dynamically via `tools/list`, and the server's new
`structured_content` fields ride alongside the text output the client already
reads.

Server-side additions: target discovery tracking (`list_targets`,
`get_target_info`), `diff_scans`, `structured_content` on `run_nmap` and
`run_nuclei`, a non-root Docker image, a budget-exhaustion fix that keeps
findings and report tools usable, argument-injection guards on
hydra/sqlmap/ffuf, and cargo-deny plus MSRV CI jobs. Badge tool count
bumped 43 to 46.

## [0.2.9] - 2026-08-02

Lockstep release tracking raven-nest-mcp 0.2.9. No client-side wire or tool
changes. Server-side additions: a machine-readable tool manifest
(`docs/MCP_TOOLS.md`) so static MCP security scanners can read the tool surface,
and a reworded `run_gitleaks` description.

## [0.2.8] - 2026-07-18

Lockstep release tracking raven-nest-mcp 0.2.8. No client-side wire or tool
changes. Server-side additions: a NetExec output parser (completing structured
parser coverage across all 22 tools) and `serverInfo.name` aligned to the MCP
registry name. Adds status badges to the README.

## [0.2.7] - 2026-07-16

Client-only maintenance release: correctness fixes plus a dead-code and
duplication sweep. No change to the server wire protocol or tool surface.

### Fixed
- `coerceArgs`: an empty value on a numeric field (e.g. a stray `port=`) no longer
  coerces to `0` via `Number("")`. Empty/whitespace input is kept as the raw string
  so the server validates and reports it instead of silently receiving `0`.
- `tokenize`: a backslash now escapes a following quote character
  (`title="SQL \"injection\""` → `title=SQL "injection"`). Other backslashes stay
  literal, so Windows paths and regex in finding values survive intact.
- `McpClient.connect`: the server's negotiated `protocolVersion` is checked against
  the version the client implements, failing fast with a clear error on mismatch
  instead of proceeding over an unknown wire contract.
- MCP `clientInfo` handshake reports the package version.

### Changed
- Deduplicated the `list` / `call` / `describe` logic shared by the CLI and REPL into
  `runList` / `runCall` / `runDescribe`.
- Folded the repeated `name=<number>` scan-option parsing into a single `numOpt()` helper.
- Transport reads server stderr via `stderr: "inherit"`, so diagnostics reach the
  terminal and the kernel drains the pipe (a chatty tool can't block).
- Guarded `main()` with `import.meta.main` and exported `tokenize` / `coerceArgs`, so the
  pure tests import the shipped functions instead of copy-pasted duplicates.

### Removed
- Unused types: all of `src/types/scan.ts`, `Finding` / `Severity`, and
  `ClientCapabilities` / `LogLevel` / `LoggingNotificationParams`.
- The unread stderr-capture buffer and `getStderr()`, `McpClient.refreshTools()`, and
  the redundant `src/client/index.ts` barrel. Net ~200 fewer source lines, no behaviour change.

## [0.2.6] and earlier

Prior releases tracked raven-nest-mcp server feature parity in lockstep. See the git
history (`git log`, tag `v0.2.6`) and `PROGRESS.md` (steps 1-48) for the full record.

[0.2.7]: https://gitlab.com/tidynest/raven-nest-client/-/compare/v0.2.6...v0.2.7
