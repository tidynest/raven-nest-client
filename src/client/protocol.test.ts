// src/client/protocol.test.ts
// Protocol version negotiation, run against the scripted stdio server. The
// fixture answers the handshake with FIXTURE_PROTOCOL_VERSION when it is set.

import { describe, test, expect, afterEach } from "bun:test";
import { resolve } from "path";
import { McpClient, PROTOCOL_VERSIONS } from "./mcp-client";

const FIXTURE = resolve(import.meta.dir, "..", "..", "tests", "fixtures", "progress-server.ts");

/** Connect to a fixture that answers the handshake with `version`. */
async function negotiate(version: string): Promise<string> {
    process.env.FIXTURE_PROTOCOL_VERSION = version;
    const client = new McpClient(FIXTURE);
    try {
        return (await client.connect()).protocolVersion;
    } finally {
        await client.disconnect();
    }
}

describe("protocol version", () => {
    afterEach(() => {
        delete process.env.FIXTURE_PROTOCOL_VERSION;
    });

    test("an older version the client speaks is accepted", async () => {
        const oldest = PROTOCOL_VERSIONS[PROTOCOL_VERSIONS.length - 1]!;
        expect(await negotiate(oldest)).toBe(oldest);
    });

    test("a version the client does not speak is refused", async () => {
        expect(negotiate("2026-07-28")).rejects.toThrow("Server negotiated MCP protocol 2026-07-28");
    });
});
