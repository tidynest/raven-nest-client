// index.ts
// CLI entry point - connects to the Rust MCP server and dispatches
// subcommands or starts an interactive REPL with tab completion.
// Run: bun run index.ts [list | call <tool> [key=value ...] | describe <tool>]
// Flags: --version, --help, --no-color

import { createInterface } from "readline";
import { McpClient } from "./src/client/mcp-client";
import { RavenHelpers } from "./src/client/helpers";
import { handleScanCommand } from "./src/commands/scan";
import { handleFindingCommand, parseArgs, parseCvss } from "./src/commands/finding";
import { handleEngagementCommand } from "./src/commands/engagement";
import { handleReconCommand } from "./src/commands/recon";
import { handleWebCommand } from "./src/commands/web";
import { handleSmbCommand } from "./src/commands/smb";
import type { ToolDefinition } from "./src/types";
import type { Confirm } from "./src/client/elicitation";
import { SERVER_BIN } from "./src/config";
import pkg from "./package.json";

// Disable ANSI when --no-color flag is passed or NO_COLOR env is set
const noColor = process.argv.includes("--no-color") || !!process.env.NO_COLOR;
const ansi = (code: string) => noColor ? "" : code;

// ANSI colour codes - warm palette for terminal output
const c = {
    name:   ansi("\x1b[33m"),     // amber   - tool names
    dim:    ansi("\x1b[2m"),      // dim     - descriptions and metadata
    label:  ansi("\x1b[36m"),     // cyan    - labels and headings
    err:    ansi("\x1b[31m"),     // red     - errors
    ok:     ansi("\x1b[32m"),     // green   - success messages
    prompt: ansi("\x1b[35m"),     // magenta - REPL prompt
    reset:  ansi("\x1b[0m"),      // reset all styles
} as const;

/** Tokenize a REPL input line respecting quoted strings.
 *  Handles double and single quotes so multi-word values survive intact
 *  (e.g. title="SQL Injection" -> the single token title=SQL Injection).
 *  A backslash escapes a following quote (title="a\"b" -> a"b); every other
 *  backslash is literal, so Windows paths and regex in values survive.
 *  Exported so tests exercise the shipped function, not a copy. */
export function tokenize(line: string): string[] {
    const tokens: string[] = [];
    let current = "";
    let quote = "";

    for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        // Backslash escapes only a following quote char - consume it literally.
        if (ch === "\\" && (line[i + 1] === '"' || line[i + 1] === "'")) {
            current += line[++i]!;
            continue;
        }
        if (quote) {
            if (ch === quote) quote = "";
            else current += ch;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === " ") {
            if (current) { tokens.push(current); current = ""; }
        } else {
            current += ch;
        }
    }
    if (current) tokens.push(current);
    return tokens;
}

/** Coerce string values to their schema-declared types before sending to the
 *  server. parseArgs() returns all strings, but JSON-RPC needs proper types.
 *  Looks up each key in the tool's inputSchema and converts "integer"/"number"
 *  to Number and "boolean" to true/false. Unknown keys, and values that don't
 *  parse as a number, pass through as strings so the server validates them.
 *  Typed to just the schema shape it reads, so tests can pass minimal tools. */
export function coerceArgs(
    raw:  Record<string, string>,
    tool: { inputSchema: { properties?: Record<string, unknown> } },
): Record<string, unknown> {
    const props = tool.inputSchema.properties ?? {};
    const result: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(raw)) {
        const schema = props[key] as Record<string, unknown> | undefined;
        if (!schema) {
            result[key] = value;
            continue;
        }

        // Schema type can be a string ("integer"), array (["integer","null"]),
        // or comma-joined string from display ("integer,null")
        const typeVal = schema.type;
        const types: string[] = Array.isArray(typeVal)
            ? typeVal
            : String(typeVal ?? "string").split(",").map(t => t.trim());

        if (types.includes("number") || types.includes("integer")) {
            // Number("") and Number("  ") are 0 - treat an empty value as
            // unparseable so a stray `key=` doesn't silently become 0.
            const num = value.trim() === "" ? NaN : Number(value);
            if (!Number.isNaN(num) && !Number.isFinite(num)) throw new Error(`${key} must be finite.`);
            result[key] = isNaN(num) ? value : num;
        } else if (types.includes("boolean")) {
            if (value !== "true" && value !== "false") throw new Error(`${key} must be true or false.`);
            result[key] = value === "true";
        } else {
            result[key] = value;
        }
    }
    return result;
}

/** Print a compact summary of all available tools: name, truncated
 *  description, and required parameters. */
function printToolList(tools: ToolDefinition[]): void {
    console.log(`${tools.length} tools registered. Some need separate software or permission.`);
    console.log("Use describe followed by a tool name to check its fields.\n");
    for (const tool of tools) {
        const params = tool.inputSchema.required?.join(", ") || "none";
        console.log(`  ${c.name}${tool.name}${c.reset}`);
        console.log(`    ${c.dim}${tool.description.slice(0, 80)}${c.reset}`);
        console.log(`    ${c.label}required:${c.reset} ${params}\n`);
    }
}

/** Print detailed information about a single tool, including all
 *  parameters with their types, requirement status, and descriptions. */
function printToolDetail(tool: ToolDefinition): void {
    console.log(`\n  ${c.name}${tool.name}${c.reset}`);
    console.log(`  ${c.dim}${tool.description}${c.reset}\n`);

    const props = tool.inputSchema.properties ?? {};
    const required = new Set(tool.inputSchema.required ?? []);

    if (Object.keys(props).length === 0) {
        console.log(`  ${c.dim}No parameters. Leave the field list empty.${c.reset}\n`);
        return;
    }

    console.log("  Include every required field. Omit optional fields to use server defaults.");
    console.log('  Write one name=value per field. Quote spaces: title="My review".');
    console.log("  Use true or false for switches.");
    if (tool.name === "save_finding" && props.custom_fields) {
        console.log(`  For configured fields, use custom_fields='{"business_impact":"Delayed review"}'.`);
    } else if (tool.name === "attach_evidence") {
        console.log("  Supply either content or source_path. Do not send both.");
    } else if (tool.name === "generate_report" && props.fail_on) {
        console.log("  fail_on adds a severity check to the summary. It does not change the exit code.");
    } else {
        console.log("  Object fields need a client that sends JSON objects.");
    }
    console.log();
    console.log(`  ${c.label}Parameters:${c.reset}`);
    for (const [name, schema] of Object.entries(props)) {
        const s = schema as Record<string, unknown>;
        const fromTemplate = tool.name === "save_finding" && props.template
            && ["title", "description", "severity"].includes(name);
        const tag = fromTemplate ? "required without a template" : required.has(name) ? `${c.err}required${c.reset}` : `${c.dim}optional${c.reset}`;
        const type = Array.isArray(s.type) ? s.type.filter(t => t !== "null").join(" or ") : s.type ?? "any";
        console.log(`    ${c.name}${name}${c.reset} (${type}) [${tag}]`);
        if (s.description) {
            console.log(`      ${c.dim}${s.description}${c.reset}`);
        }
    }
    console.log();
}

/** Fetch and print the compact tool list. Shared by the CLI and REPL. */
async function runList(client: McpClient): Promise<void> {
    const { tools } = await client.listTools();
    printToolList(tools);
}

/** Look up a tool by name and print its detail, or an "unknown tool" error. */
async function runDescribe(client: McpClient, toolName: string): Promise<void> {
    const { tools } = await client.listTools();
    const match = tools.find(t => t.name === toolName);
    if (match) printToolDetail(match);
    else throw new Error(`Unknown tool: ${toolName}. Use list to check the spelling.`);
}

/** Coerce args to their schema types, invoke the tool, then print each content
 *  block and the elapsed time. Shared by the CLI and REPL call paths. A result
 *  the server flagged with isError is printed to stderr as a failure, and the
 *  function returns false so the CLI can exit non-zero. */
export async function runCall(client: McpClient, toolName: string, argTokens: string[]): Promise<boolean> {
    const { tools } = await client.listTools();
    const def       = tools.find(t => t.name === toolName);
    const raw       = parseArgs(argTokens);
    if (toolName === "save_finding" && raw.cvss !== undefined) parseCvss(raw.cvss);
    const args: Record<string, unknown> = def ? coerceArgs(raw, def) : raw;
    if (toolName === "save_finding" && raw.custom_fields !== undefined) {
        const hint = `Use custom_fields='{"business_impact":"Delayed review"}' with text values only.`;
        let fields: unknown;
        try {
            fields = JSON.parse(raw.custom_fields);
        } catch {
            throw new Error(hint);
        }
        if (!fields || typeof fields !== "object" || Array.isArray(fields)
            || Object.values(fields).some(value => typeof value !== "string")) {
            throw new Error(hint);
        }
        args.custom_fields = fields;
    }

    const t0        = performance.now();
    const result    = await client.callTool(toolName, args);
    const elapsed   = ((performance.now() - t0) / 1000).toFixed(1);

    if (result.isError) {
        console.error(`${c.err}${toolName} failed:${c.reset}`);
        for (const block of result.content) console.error(block.text);
        console.error(`${c.dim}(failed after ${elapsed}s)${c.reset}`);
        return false;
    }
    for (const block of result.content) console.log(block.text);
    console.log(`${c.dim}(completed in ${elapsed}s)${c.reset}`);
    return true;
}

/** Main entry point. Handles CLI flags (--version, --help), dispatches
 *  subcommands (list, call, describe), or falls through to the REPL. */
async function main() {
    // Filter out flags so positional args are clean
    const args = process.argv.filter(a => a !== "--no-color");
    const command = args[2];

    // Handle CLI flags before connecting to the server
    if (process.argv.includes("--version")) {
        console.log(`raven-nest-client v${pkg.version}`);
        return;
    }
    if (process.argv.includes("--help")) {
        console.log(`${c.label}raven-nest-client${c.reset} v${pkg.version}`);
        console.log(`\n${c.label}Usage:${c.reset} Run one line in your terminal. Replace TOOL with a name from list.`);
        console.log(`  bun run index.ts                 Open the interactive prompt. Type help there.`);
        console.log(`  bun run index.ts list            See what the server offers.`);
        console.log(`  bun run index.ts describe TOOL   Check required and optional fields.`);
        console.log(`  bun run index.ts call TOOL       Run it. Add each field as name=value.\n`);
        console.log(`${c.label}Example:${c.reset} Read saved findings without starting a scan.`);
        console.log(`  bun run index.ts describe list_findings`);
        console.log(`  bun run index.ts call list_findings\n`);
        console.log(`${c.label}Flags:${c.reset}`);
        console.log(`  --help       Show these instructions without connecting.`);
        console.log(`  --version    Print the client version and exit.`);
        console.log(`  --no-color   Turn off colours for this run.\n`);
        console.log(`A listed tool can be disabled. Metasploit needs a separate service.`);
        console.log(`Set RAVEN_SERVER to a server path or launch command if needed.`);
        console.log(`Using the compiled client? Replace bun run index.ts with ./raven-nest-client.`);
        return;
    }

    // No command given - drop into interactive mode
    if (!command) {
        await repl();
        return;
    }

    // Set up a client with progress callback for long-running tools
    const client = new McpClient(SERVER_BIN, (msg) => {
        console.error(`${c.dim}[progress] ${msg}${c.reset}`);
    }, undefined, terminalConfirm());
    const toolName = args[3];

    // Reject malformed commands before starting a server.
    const fields = args.slice(4);
    const valid = (command === "list" && args.length === 3)
        || (command === "describe" && toolName && !fields.length)
        || (command === "call" && toolName && fields.every(field => /^[a-zA-Z_]\w*=/.test(field)));
    if (!valid || toolName?.startsWith("--")) {
        console.error(`${c.err}Usage:${c.reset} Choose one terminal command:`);
        console.error("  bun run index.ts list");
        console.error("  bun run index.ts describe TOOL");
        console.error("  bun run index.ts call TOOL   Add fields as name=value.");
        console.error("For interactive shortcuts, run bun run index.ts first. Then type help.");
        process.exitCode = 2;
        return;
    }

    try {
        await connect(client);

        switch (command) {
            case "list":
                await runList(client);
                break;
            case "call":
                if (!(await runCall(client, toolName!, fields))) process.exitCode = 1;
                break;
            case "describe":
                await runDescribe(client, toolName!);
                break;
        }
    } catch (err) {
        console.error(`${c.err}Error:${c.reset}`, (err as Error).message);
        process.exitCode = 1;
    } finally {
        // Always disconnect to kill the server process cleanly
        await client.disconnect();
    }
}

/** Wraps readline.question in a Promise for async/await usage. */
function ask(rl: ReturnType<typeof createInterface>, prompt: string): Promise<string> {
    return new Promise(resolve => rl.question(prompt, resolve));
}

/** Builds the yes-or-no prompt the server's approval questions go through,
 *  or undefined when stdin is not a terminal and nobody can answer.
 *  `shared` returns the REPL's readline when there is one: two interfaces on
 *  one stdin would fight over the input. Only an explicit "y" or "yes" is a yes. */
function terminalConfirm(shared?: () => ReturnType<typeof createInterface> | null): Confirm | undefined {
    if (!process.stdin.isTTY) return undefined;
    return async (message) => {
        const own = shared?.() ? null : createInterface({ input: process.stdin, output: process.stderr });
        try {
            const reply = await ask(
                (shared?.() ?? own)!,
                `\n${c.label}The server asks for your approval:${c.reset}\n${message}\n${c.label}Approve? [y/N]${c.reset} `,
            );
            return /^y(es)?$/i.test(reply.trim());
        } finally {
            own?.close();
        }
    };
}

/** Interactive REPL with tab completion for commands and tool names.
 *  Supports all CLI commands plus scan/finding management shortcuts. */
async function repl() {
    // Declared outside try so finally can close it even on setup exceptions
    let rl: ReturnType<typeof createInterface> | null = null;

    // Set up client with progress callback
    const client = new McpClient(SERVER_BIN, (msg) => {
        console.error(`${c.dim}[progress] ${msg}${c.reset}`);
    }, undefined, terminalConfirm(() => rl));
    const helpers = new RavenHelpers(client);

    try {
        await connect(client);
        console.log(`${c.dim}Type "help" for commands, "quit" to exit.${c.reset}\n`);

        // Fetch tools early so tab completion has tool names available
        const { tools } = await client.listTools();
        // Seed the active engagement so the prompt can show it (best-effort).
        let active = await helpers.activeEngagement().catch(() => undefined);
        const commands = ["list", "call", "describe", "scan", "scans", "finding", "findings", "engagement", "engagements", "report", "recon", "web", "smb", "help", "quit"];

        // Set up readline with tab completion and in-session history
        rl = createInterface({
            input:       process.stdin,
            output:      process.stdout,
            history:     [],
            historySize: 100,
            completer(line: string): [string[], string] {
                const parts = line.split(" ");

                // Complete tool names after "call" or "describe"
                if (parts.length === 2 && (parts[0] === "call" || parts[0] === "describe")) {
                    const prefix = parts[1]!;
                    const matches = tools
                        .map(t => t.name)
                        .filter(n => n.startsWith(prefix))
                        .map(n => `${parts[0]} ${n}`);
                    return [matches, line];
                }

                // Complete command names at the start of the line
                if (parts.length === 1) {
                    const matches = commands.filter(cmd => cmd.startsWith(line));
                    return [matches, line];
                }

                return [[], line];
            },
        });

        // Main REPL loop - reads a line, dispatches, repeats
        while (true) {
            const line = await ask(rl, `${c.prompt}raven${active ? ` (${active})` : ""}>${c.reset} `);
            if (line === "quit") break;
            if (!line.trim()) continue;

            // Quote-aware split so multi-word values survive intact
            const parts    = tokenize(line);
            const cmd      = parts[0];
            const toolName = parts[1];

            try {
                switch (cmd) {
                    case "list":
                        await runList(client);
                        break;

                    case "call":
                        if (!toolName) {
                            console.log(`${c.label}Usage:${c.reset} call TOOL followed by any name=value fields. Try call list_findings.`);
                            break;
                        }
                        await runCall(client, toolName, parts.slice(2));
                        break;

                    case "describe":
                        if (!toolName) {
                            console.log(`${c.label}Usage:${c.reset} describe TOOL. Try describe list_findings.`);
                            break;
                        }
                        await runDescribe(client, toolName);
                        break;

                    // Scan management shortcuts
                    case "scan":
                        await handleScanCommand(helpers, parts, c);
                        break;

                    case "scans":
                        console.log(await helpers.listScans());
                        break;

                    // Finding management shortcuts
                    case "finding":
                        await handleFindingCommand(helpers, parts, c);
                        break;

                    case "findings":
                        console.log(await helpers.listFindings());
                        break;

                    // Engagement management shortcuts - track active for the prompt
                    case "engagement":
                        active = (await handleEngagementCommand(helpers, parts, c)) ?? active;
                        break;

                    case "engagements":
                        active = (await handleEngagementCommand(helpers, ["engagement", "list"], c)) ?? active;
                        break;

                    // Recon workflow - nmap discovery then whatweb on web ports
                    case "recon":
                        await handleReconCommand(helpers, parts, c);
                        break;

                    // Web workflow - whatweb, then katana, then nuclei
                    case "web":
                        await handleWebCommand(helpers, parts, c);
                        break;

                    // SMB/AD workflow - enum4linux_ng, then read-only netexec
                    case "smb":
                        await handleSmbCommand(helpers, parts, c);
                        break;

                    // Report generation - optional title=... and format=... args
                    case "report": {
                        const a = parseArgs(parts.slice(1));
                        console.log(await helpers.generateReport(a.title, a.format));
                        break;
                    }

                    case "help":
                        console.log(`\n${c.label}Tools${c.reset}  Type one line at a time. Replace words in capitals.`);
                        console.log(`  list                       Show registered tools, including disabled ones.`);
                        console.log(`  describe TOOL              Check fields first. Try describe list_findings.`);
                        console.log(`  call TOOL                  Add fields as name=value. Quote text with spaces.`);
                        console.log(`  call list_findings         Example with no fields.`);
                        console.log(`  Metasploit needs a separate service. Docker does not include wordlists.\n`);
                        console.log(`${c.label}Engagements${c.reset}  An engagement keeps one project's findings together.`);
                        console.log(`  engagement set NAME        Create or select a project. Try engagement set demo.`);
                        console.log(`  engagement list            Show projects and the active one.`);
                        console.log(`  engagements                Same as engagement list.\n`);
                        console.log(`${c.label}Findings${c.reset}  Copy ID from findings. For example, save a note like this:`);
                        console.log(`  finding save title=Review severity=info description="Check logs" target=demo tool=manual`);
                        console.log(`  findings                   List saved notes and their IDs.`);
                        console.log(`  finding get ID             Read one note.`);
                        console.log(`  finding delete ID          Remove one note. Check the ID first.`);
                        console.log(`  report                     Write a Markdown report for this project.`);
                        console.log(`  report title="My review" format=html`);
                        console.log(`                             Either field is optional. Formats: markdown, html, json, sarif.\n`);
                        console.log(`${c.label}Background work${c.reset}  Keep this session open. Copy ID from scans.`);
                        console.log(`  scan list                  Show jobs and their IDs. The short form is scans.`);
                        console.log(`  scan status ID             Check whether the job finished.`);
                        console.log(`  scan results ID            Read output. For a page, add offset=0 limit=20.`);
                        console.log(`  scan cancel ID             Ask the server to stop a running job.`);
                        console.log(`  scan launch TOOL TARGET    Start a scan. Try scan launch nmap 127.0.0.1.`);
                        console.log(`  recon TARGET               Find services, then identify web servers. Try recon 127.0.0.1.`);
                        console.log(`  web TARGET                 Fingerprint, crawl, then scan a web target. Try web 127.0.0.1.`);
                        console.log(`  smb TARGET                 Enumerate SMB, then read-only checks with user=/pass=. Try smb 127.0.0.1.`);
                        console.log(`  Only scan systems you own or have written permission to test.\n`);
                        console.log(`${c.label}Session${c.reset}`);
                        console.log(`  help                       Show this list. Tab completes commands and tool names.`);
                        console.log(`  quit                       Close the prompt and stop the server.\n`);
                        break;

                    default:
                        console.log(`${c.err}Unknown command:${c.reset} ${cmd}. Type help to see the commands.`);
                        break;
                }
            } catch (err) {
                console.error(`${c.err}Error:${c.reset}`, (err as Error).message);
            }
        }
    } catch (err) {
        console.error(`${c.err}Error:${c.reset}`, (err as Error).message);
        process.exitCode = 1;
    } finally {
        // Close readline in finally so exceptions between creation and the
        // while loop can't leave stdin open and hang the process
        rl?.close();
        await client.disconnect();
    }
}

/** Connect to the MCP server and print connection info.
 *  Used by both one-shot commands and the interactive REPL. */
async function connect(client: McpClient): Promise<void> {
    console.log(`${c.dim}Connecting to raven-nest-mcp...${c.reset}`);
    const info = await client.connect();
    console.log(`${c.ok}Connected:${c.reset} ${info.serverInfo.name} v${info.serverInfo.version}`);
    console.log(`${c.dim}Protocol: ${info.protocolVersion}${c.reset}\n`);
}

// Only auto-run the CLI when executed directly (bun run index.ts). Guarding on
// import.meta.main lets tests import tokenize/coerceArgs without launching main().
if (import.meta.main) main().catch(console.error);
