// src/run-call.test.ts
// A failed tool call must read as a failure: runCall reports a result the
// server flagged with isError and returns false, so the CLI exits non-zero.
// A request that times out tells the server to cancel it.

import { describe, test, expect, spyOn } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCall, tokenize } from "../index";
import type { McpClient } from "./client/mcp-client";
import { StdioTransport } from "./client/transport";

function fakeClient(isError: boolean): McpClient {
    return {
        listTools: async () => ({ tools: [] }),
        callTool: async () => ({ content: [{ type: "text", text: "nmap could not run the scan" }], isError }),
    } as unknown as McpClient;
}

describe("runCall", () => {
    test("only save_finding accepts custom fields as a JSON text map", async () => {
        const client = fakeClient(false);
        const send = spyOn(client, "callTool");
        const fields = tokenize(`custom_fields='{"impact":"Delayed review"}'`);
        await runCall(client, "save_finding", fields);
        expect(send.mock.calls[0]?.[1]).toEqual({ custom_fields: { impact: "Delayed review" } });
        await runCall(client, "other", fields);
        expect(send.mock.calls[1]?.[1]).toEqual({ custom_fields: '{"impact":"Delayed review"}' });
        for (const bad of ["{", "[]", "null", "42", '{"impact":3}', '{"impact":{}}']) {
            await expect(runCall(client, "save_finding", [`custom_fields=${bad}`])).rejects.toThrow("custom_fields");
        }
        expect(send).toHaveBeenCalledTimes(2);
    });
    test("an isError result goes to stderr and returns false", async () => {
        const err = spyOn(console, "error").mockImplementation(() => {});
        const out = spyOn(console, "log").mockImplementation(() => {});
        try {
            expect(await runCall(fakeClient(true), "run_nmap", [])).toBe(false);
            expect(err.mock.calls.flat().join(" ")).toContain("nmap could not run the scan");
            expect(out.mock.calls.flat().join(" ")).not.toContain("nmap could not run the scan");
        } finally {
            err.mockRestore();
            out.mockRestore();
        }
    });

    test("a normal result goes to stdout and returns true", async () => {
        const out = spyOn(console, "log").mockImplementation(() => {});
        try {
            expect(await runCall(fakeClient(false), "run_nmap", [])).toBe(true);
            expect(out.mock.calls.flat().join(" ")).toContain("nmap could not run the scan");
        } finally {
            out.mockRestore();
        }
    });
});

describe("StdioTransport timeout", () => {
    test("sends notifications/cancelled for the request it gives up on", async () => {
        // A stand-in server that never answers and records what it receives.
        const dir = mkdtempSync(join(tmpdir(), "raven-cancel-"));
        const log = join(dir, "received.jsonl");
        const server = join(dir, "silent-server");
        await Bun.write(server, `#!/bin/sh\ncat > "${log}"\n`);
        chmodSync(server, 0o755);

        const transport = new StdioTransport(server, 50);
        await transport.start();
        await expect(transport.request("tools/call", { name: "run_nmap" })).rejects.toThrow("timed out");
        await Bun.sleep(50);
        await transport.stop();

        const sent = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
        const cancel = sent.find((m) => m.method === "notifications/cancelled");
        expect(cancel?.params?.requestId).toBe(sent[0].id);
    });
});
