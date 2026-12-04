#!/usr/bin/env bun
// tests/fixtures/elicit-server.ts
// Scripted stdio MCP server for src/client/elicitation.test.ts. On each
// tools/call it first sends the client a request of its own, then returns the
// client's reply as the tool result, so a test can read what the client said.
//
// The server request reuses the tool call's id on purpose. The two counters
// are independent in JSON-RPC, and a client that mixed them up would take the
// server's question for the answer to its own call.
//
// FIXTURE_REQUEST_METHOD and FIXTURE_SCHEMA override the method and the
// requestedSchema of that request.

const send = (message: unknown) => process.stdout.write(JSON.stringify(message) + "\n");

const method = process.env.FIXTURE_REQUEST_METHOD ?? "elicitation/create";
const requestedSchema = JSON.parse(
    process.env.FIXTURE_SCHEMA ??
        '{"type":"object","properties":{"approve":{"type":"boolean","description":"Run this exploit"}}}',
);

for await (const line of console) {
    if (!line.trim()) continue;
    const message = JSON.parse(line);

    if (message.method === "initialize") {
        send({
            jsonrpc: "2.0",
            id: message.id,
            result: {
                protocolVersion: message.params.protocolVersion,
                capabilities: { tools: {} },
                serverInfo: { name: JSON.stringify(message.params.capabilities), version: "0.0.0" },
            },
        });
    } else if (message.method === "tools/call") {
        send({
            jsonrpc: "2.0",
            id: message.id,
            method,
            params: { mode: "form", message: "CONFIRM EXPLOIT: exploit/test", requestedSchema },
        });
    } else if (message.id !== undefined && !message.method) {
        // The client's reply to our request: hand it back as the tool result.
        const { result, error } = message;
        send({
            jsonrpc: "2.0",
            id: message.id,
            result: { content: [{ type: "text", text: JSON.stringify(result ?? { error }) }], isError: false },
        });
    }
}
