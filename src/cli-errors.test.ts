// src/cli-errors.test.ts
// Bad input must read as an error: malformed commands exit with 2 before a
// server starts, and a mistyped value is refused instead of being changed.
// Also covers how the transport ends a server, and what happens to waiting
// requests when the server goes away first.

import { StdioTransport } from "./client/transport";
import { mkdtempSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { parseCvss } from "./commands/finding";
import { coerceArgs } from "../index";
import { fixHint } from "./cli-errors";

for (const args of [["unknown"], ["call"], ["describe"], ["--typo"], ["list", "extra"], ["describe", "a", "b"], ["call", "list_findings", "broken"]]) {
    test(`invalid invocation: ${args.join(" ")}`, () => {
        const result = Bun.spawnSync([process.execPath, "run", "index.ts", ...args], {
            env: { ...process.env, RAVEN_SERVER: "/missing/raven-server" },
            stdin: "ignore",
        });
        expect(result.exitCode).toBe(2);
        expect(result.stderr.toString()).toContain("Usage:");
        expect(result.stdout.toString()).not.toContain("Connecting");
    });
}

const schema = { inputSchema: { properties: {
    enabled: { type: ["boolean", "null"] },
    score: { type: "number" },
} } };

test("a mistyped switch is not silently disabled", () => {
    expect(coerceArgs({ enabled: "false" }, schema).enabled).toBe(false);
    expect(() => coerceArgs({ enabled: "yes" }, schema)).toThrow("true or false");
});

test("non-finite numbers cannot be serialised as null", () => {
    expect(() => coerceArgs({ score: "1e999" }, schema)).toThrow("finite");
});

test("stop gives a stdio server EOF before signalling it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "raven-close-"));
    const script = join(dir, "server");
    writeFileSync(script, `#!/bin/sh
read -r request
printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{}}'
cat >/dev/null
touch "$0.closed"
`, { mode: 0o700 });
    const transport = new StdioTransport(script, 1000);
    try {
        await transport.start();
        await transport.request("ping");
        await transport.stop();
        expect(existsSync(script + ".closed")).toBe(true);
    } finally {
        await transport.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});

test("unexpected server exit rejects pending requests before the deadline", async () => {
    const transport = new StdioTransport("/usr/bin/dd bs=1 count=1 of=/dev/null status=none", 500);
    await transport.start();
    try {
        await expect(transport.request("ping")).rejects.toThrow("closed");
    } finally {
        await transport.stop();
    }
});

for (const value of ["", "-1", "11", "NaN", "Infinity"]) {
    test(`reject invalid finding score: ${value}`, () => {
        expect(() => parseCvss(value)).toThrow("0 to 10");
    });
}

test("finding score bounds are inclusive", () => {
    expect(parseCvss("0")).toBe(0);
    expect(parseCvss("10")).toBe(10);
});

// fixHint gives every failure an actionable next step, chosen by the words in
// the message, never a hard-coded tool list. One keyword per rule confirms the
// right rule fired without pinning the whole sentence.
const CALL_CASES: [string, string][] = [
    ["Unknown tool: nope_tool", "exact names"],
    ["out of scope: 10.0.0.1 is an authorization boundary", "allowlist"],
    ["tool not allowed: nmap", "allowed_tools"],
    ["Metasploit is disabled", "[metasploit]"],
    ["netexec is disabled", "[netexec]"],
    ["this scan needs root for a raw socket", "raw-socket"],
    ["could not connect to msfrpcd", "RPC daemon"],
    ["path must be under the output directory", "SecLists"],
    ["unknown field 'frobnicate'", "field names"],
    ["use one of: fast, service, os", "allowed values"],
    ["missing field `target`", "required field is missing"],
    ["not a valid uuid", "Copy it exactly"],
    ["the call timed out after 610000ms", "timeout_secs"],
    ["cancelled by the client", "cancelled the call"],
    ["nmap failed (exit 1): host unreachable", "exited with an error"],
];
for (const [message, needle] of CALL_CASES) {
    test(`call-phase hint fires for ${message.slice(0, 40)}`, () => {
        expect(fixHint(message, "call")).toContain(needle);
    });
}

const CONNECT_CASES: [string, string][] = [
    ["Server not found: /missing/raven-server", "no server to launch"],
    ["Server closed the connection", "stopped before the handshake"],
    ["unsupported protocol version", "protocol versions"],
];
for (const [message, needle] of CONNECT_CASES) {
    test(`connect-phase hint fires for ${message.slice(0, 40)}`, () => {
        expect(fixHint(message, "connect")).toContain(needle);
    });
}

test("phase selects the rule set, not just the fallback", () => {
    // "protocol" is a connect concern; in call phase no rule matches it.
    const msg = "the two sides speak a different protocol version";
    expect(fixHint(msg, "connect")).toContain("protocol versions");
    expect(fixHint(msg, "call")).toContain("Run describe");
});

test("the default phase is call", () => {
    expect(fixHint("missing field target")).toBe(fixHint("missing field target", "call"));
});

test("first match wins, most specific before generic", () => {
    const msg = "out of scope: 1.2.3.4; the probe failed (exit 1)";
    expect(fixHint(msg, "call")).toContain("allowlist");
});

test("an unmatched failure still returns an actionable hint", () => {
    expect(fixHint("something odd happened", "call")).toContain("Run describe");
    expect(fixHint("something odd happened", "connect")).toContain("Could not reach the server");
});

test("fixHint never returns an empty string, in either phase", () => {
    const messages = ["", "???", "weird", "out of scope", "missing field x", "timed out", "unknown tool"];
    for (const m of messages) {
        for (const phase of ["call", "connect"] as const) {
            expect(fixHint(m, phase).length).toBeGreaterThan(0);
        }
    }
});
