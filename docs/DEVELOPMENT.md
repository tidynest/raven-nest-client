# Development

[Client home](../README.md) · [Setup](SETUP.md)

## Tests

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

The end-to-end tests cover 36 of the server tools against Juice Shop (port 3000) and bWAPP (port 80), plus local filesystem fixtures for the secret scanners (gitleaks, trufflehog) and pure-function tests for the recon parser, tokenizer, and arg coercion.
Metasploit tests require `msfrpcd` running on port 55553.

## Project structure

| File | Purpose |
|------|---------|
| `index.ts` | CLI entry point - one-shot commands, REPL with tab completion |
| `src/config.ts` | Shared config - server binary + config paths (env-overridable) |
| `src/client/mcp-client.ts` | High-level MCP client - handshake, tool listing/caching, tool calls |
| `src/client/transport.ts` | Stdio transport - JSON-RPC over stdin/stdout, timeouts, notification dispatch, replies to server requests, config env injection |
| `src/client/helpers.ts` | Typed wrappers - finding CRUD, scan management, engagement scoping, report generation |
| `src/commands/scan.ts` | REPL scan subcommand dispatcher |
| `src/commands/finding.ts` | REPL finding subcommand dispatcher |
| `src/commands/engagement.ts` | REPL engagement subcommand dispatcher |
| `src/commands/recon.ts` | Recon workflow - nmap discovery → whatweb on web ports (deterministic pipeline) |
| `src/types/jsonrpc.ts` | JSON-RPC 2.0 types + notification type |
| `src/types/mcp.ts` | MCP protocol types |
| `src/types/finding.ts` | `SaveFindingParams` - the save_finding request shape |
| `src/client/mcp-client.test.ts` | Integration tests - handshake, tools, findings, scans, caching, errors |
| `src/client/helpers.test.ts` | Helper layer tests - typed finding/scan wrappers |
| `src/commands/engagement.test.ts` | Engagement command tests - set → active → list round-trip |
| `src/client/elicitation.ts` | Answers a server's `elicitation/create` request with a yes or no from the terminal |
| `src/client/elicitation.test.ts` | Approval questions - accept, decline, no terminal, unsupported form, against `tests/fixtures/elicit-server.ts` |
| `src/client/protocol.test.ts` | Protocol version negotiation, against `tests/fixtures/progress-server.ts` |
| `src/client/progress.test.ts` | Progress contract - token sent, `notifications/progress` received, against `tests/fixtures/progress-server.ts` |
| `tests/e2e/` | E2E tests - 36 tools against Docker targets + filesystem fixtures (6 files) |

See [docs/architecture.md](architecture.md) for the layered architecture and data flow.
