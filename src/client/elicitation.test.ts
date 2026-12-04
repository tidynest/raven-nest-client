// src/client/elicitation.test.ts
// The client's side of a server's approval question, run against a scripted
// stdio server that asks on every tool call and returns the client's reply
// as the tool result.

import { describe, test, expect, afterEach } from "bun:test";
import { resolve } from "path";
import { McpClient } from "./mcp-client";
import type { Confirm } from "./elicitation";

const FIXTURE = resolve(import.meta.dir, "..", "..", "tests", "fixtures", "elicit-server.ts");

/** Call a tool on the fixture and return what the client answered the
 *  server's request with, plus the questions `confirm` was asked. */
async function replyTo(confirm?: (asked: string[]) => Confirm) {
    const asked: string[] = [];
    const client = new McpClient(FIXTURE, undefined, undefined, confirm?.(asked));
    try {
        const handshake = await client.connect();
        const result = await client.callTool("msf_exploit", {});
        return {
            reply: JSON.parse(result.content[0]!.text),
            asked,
            announced: JSON.parse(handshake.serverInfo.name),
        };
    } finally {
        await client.disconnect();
    }
}

const answering = (yes: boolean) => (asked: string[]): Confirm => async (message) => {
    asked.push(message);
    return yes;
};

describe("elicitation", () => {
    afterEach(() => {
        delete process.env.FIXTURE_REQUEST_METHOD;
        delete process.env.FIXTURE_SCHEMA;
    });

    test("the handshake announces form elicitation", async () => {
        const { announced } = await replyTo();
        expect(announced).toEqual({ elicitation: { form: {} } });
    });

    test("a yes accepts and fills in the one boolean field", async () => {
        const { reply, asked } = await replyTo(answering(true));
        expect(reply).toEqual({ action: "accept", content: { approve: true } });
        expect(asked).toEqual(["CONFIRM EXPLOIT: exploit/test\nRun this exploit"]);
    });

    test("a no declines", async () => {
        const { reply } = await replyTo(answering(false));
        expect(reply).toEqual({ action: "decline" });
    });

    test("without a terminal the request is declined", async () => {
        const { reply } = await replyTo();
        expect(reply).toEqual({ action: "decline" });
    });

    test("a form that is not one yes-or-no field is declined unasked", async () => {
        process.env.FIXTURE_SCHEMA = JSON.stringify({
            type: "object",
            properties: { approve: { type: "boolean" }, wipe: { type: "boolean" } },
        });
        const { reply, asked } = await replyTo(answering(true));
        expect(reply).toEqual({ action: "decline" });
        expect(asked).toEqual([]);
    });

    test("a server request for an unknown method gets a method-not-found error", async () => {
        process.env.FIXTURE_REQUEST_METHOD = "sampling/createMessage";
        const { reply } = await replyTo(answering(true));
        expect(reply.error.code).toBe(-32601);
    });
});
