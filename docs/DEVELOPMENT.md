# Development

[Client home](../README.md) · [Setup](SETUP.md)

## Tests

**Quick check, no server.** `bun run check` runs the type check and the server-free unit tests, the same set CI runs. `bun run typecheck` runs the type check on its own. Both finish in seconds.

**Integration tests** need a server. Use a disposable data directory. Tests can create or delete records. If you have a local server, set `RAVEN_SERVER` to its absolute path. Otherwise use this isolated Docker setup. It does not mount your data volume.

```sh
export RAVEN_SERVER="docker run --network none --rm -i --init ghcr.io/tidynest/raven-nest-mcp:0.5.1"
```

Run the checks from the client directory:
```bash
bunx tsc --noEmit
bun test src scripts tests/e2e/phase1-pure.test.ts
```
They cover the handshake, tool calls, finding CRUD, the scan lifecycle, engagement scoping, caching, errors, progress and the config the client hands the server.

**Separate lab tests** require their own server config and Docker targets. Do not use the isolated server above. Open a new terminal first.
```bash
# Start targets
docker start juice-shop bwapp

# Run individual phases (execution order matters)
bun test tests/e2e/phase1-pure.test.ts                # pure functions, no server
bun test tests/e2e/phase2-repl.test.ts                # REPL code paths
bun test tests/e2e/phase5-edge.test.ts                # edge cases
bun test tests/e2e/phase3-security.test.ts            # nmap, whatweb, nikto, nuclei
bun test tests/e2e/phase3b-remaining-tools.test.ts    # all other tools + secret scanners + Metasploit
bun test tests/e2e/phase4-progress.test.ts            # progress/stderr separation

# Stop targets
docker stop juice-shop bwapp
```

The end-to-end tests exercise the scanning, discovery, reporting, engagement and Metasploit tools against Juice Shop (port 3000) and bWAPP (port 80), plus local filesystem fixtures for the secret scanners (gitleaks, trufflehog) and pure-function tests for the recon parser, tokenizer, and arg coercion.
Metasploit tests require `msfrpcd` running on port 55553.

## Project structure

| File | Purpose |
|------|---------|
| `index.ts` | CLI entry point. One-shot commands, and the REPL with tab completion. |
| `src/config.ts` | Shared config. Server binary and config paths, both env-overridable. |
| `src/cli-errors.ts` | Fix-hint layer. Maps a failure message to a "How to fix" line. |
| `src/client/mcp-client.ts` | High-level MCP client. Handshake, tool listing and caching, tool calls. |
| `src/client/transport.ts` | Stdio transport. JSON-RPC over stdin/stdout, timeouts, notification dispatch, replies to server requests, config and quiet-log env injection. |
| `src/client/helpers.ts` | Typed wrappers. Finding CRUD, scan management, engagement scoping, report generation. |
| `src/client/elicitation.ts` | Answers a server `elicitation/create` request with a yes or no from the terminal. |
| `src/commands/scan.ts` | REPL scan subcommand dispatcher. |
| `src/commands/finding.ts` | REPL finding subcommand dispatcher. |
| `src/commands/engagement.ts` | REPL engagement subcommand dispatcher. |
| `src/commands/recon.ts` | Recon chain. nmap discovery, then whatweb on each web port. |
| `src/commands/web.ts` | Web chain. whatweb, then katana, then nuclei. |
| `src/commands/smb.ts` | SMB chain. enum4linux_ng, then a read-only netexec check when a login is given. |
| `src/commands/chain.ts` | Shared chain stage runner. One failure format for recon, web and smb. |
| `src/types/` | JSON-RPC, MCP and finding types, with a barrel re-export in `index.ts`. |
| `src/cli-errors.test.ts` | CLI exit codes, malformed-command validation, and fix-hint rules. Pure. |
| `src/config.test.ts` | Server and config path resolution. Pure. |
| `src/run-call.test.ts` | `runCall` arg coercion and error handling, against a mock client. |
| `src/commands/web.test.ts`, `src/commands/smb.test.ts` | Chain pure functions. URL building, severity, credential parsing. |
| `src/client/mcp-client.test.ts` | Integration. Handshake, tools, findings, scans, caching, errors. |
| `src/client/helpers.test.ts` | Helper layer. Typed finding and scan wrappers. |
| `src/commands/engagement.test.ts` | Engagement command. set, active, list round-trip. |
| `src/client/elicitation.test.ts` | Approval questions, against `tests/fixtures/elicit-server.ts`. |
| `src/client/protocol.test.ts` | Protocol negotiation, against `tests/fixtures/progress-server.ts`. |
| `src/client/progress.test.ts` | Progress contract, against `tests/fixtures/progress-server.ts`. |
| `scripts/gen-badges.test.ts` | Badge generator output. |
| `tests/e2e/` | End-to-end tests against Docker targets and filesystem fixtures (6 files). |

See [docs/architecture.md](architecture.md) for the layered architecture and data flow.
