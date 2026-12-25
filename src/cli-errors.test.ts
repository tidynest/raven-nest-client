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
