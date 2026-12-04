// src/client/mcp-client.ts
// High-level MCP client - wraps StdioTransport into a clean API.
// Handles the two-step handshake (initialize -> notifications/initialized)
// and exposes typed methods for tool discovery and invocation.

import { StdioTransport } from "./transport";
import { answerElicitation, type Confirm, type ElicitParams } from "./elicitation";
import { isJsonRpcError } from "../types";
import pkg from "../../package.json";
import type {
    JsonRpcResponse,
    InitialiseResult,
    ToolDefinition,
    ToolListResult,
    ToolCallResult,
} from "../types";

/** MCP protocol versions this client speaks, newest first. It offers the
 *  first and accepts whichever of them the server answers with, so an older
 *  server still connects. The three differ in nothing this client uses over
 *  stdio: progress messages date from 2025-03-26, `structuredContent` from
 *  2025-06-18 is read only when present, and the client never batched.
 *  2026-07-28 is left out on purpose. It drops this handshake altogether. */
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

export class McpClient {
    // Cache for the tool list - populated on first listTools() call,
    // cleared on disconnect()
    private cachedTools:    ToolDefinition[] | null = null;

    // The underlying stdio transport that manages the server process
    private transport:      StdioTransport;

    // Optional callback invoked when the server sends progress notifications
    private onProgress?:    (message: string) => void;

    // Asks the person a yes-or-no question for the server. Undefined when
    // there is no terminal, and the server's question is then declined.
    private confirm?:       Confirm;

    // Source of progress tokens - one per tool call, so each is unique among
    // the requests in flight, which is all the protocol asks of a token
    private progressSeq     = 0;

    /** Creates a new MCP client targeting the given server binary.
     *  Optionally accepts a progress callback for long-running tool updates.
     *  Optional timeout (ms) overrides the default per-request deadline (DEFAULT_TIMEOUT_MS).
     *  Optional `confirm` puts a server's approval question to the person. */
    constructor(
        binPath: string,
        onProgress?: (message: string) => void,
        timeout?: number,
        confirm?: Confirm,
    ) {
        this.transport      = new StdioTransport(binPath, timeout);
        this.onProgress     = onProgress;
        this.confirm        = confirm;
    }

    /** Start the server process and complete the MCP handshake.
     *
     *  The MCP handshake is two steps:
     *  1. Client sends "initialize" with its capabilities and protocol version
     *  2. Client sends "notifications/initialized" to signal readiness
     *  Only after step 2 can the client call tools. */
    async connect(): Promise<InitialiseResult> {
        await this.transport.start();

        // Wire up progress notifications from the server so callers
        // can display scan progress, tool output, etc. in real time.
        // Also resets pending request timers so long-running tools
        // don't timeout while actively reporting progress.
        this.transport.onNotification((method, params) => {
            if (method === "notifications/progress" && params?.message) {
                this.transport.resetPendingTimers();
                this.onProgress?.(String(params.message));
            }
        });

        // Answer the two requests a server may send us. The person gets as
        // long as they need: the deadline of the tool call that is waiting on
        // their answer restarts when the question arrives and when it is answered.
        this.transport.onRequest(async (method, params) => {
            if (method === "ping") return {};
            if (method !== "elicitation/create") return undefined;
            this.transport.resetPendingTimers();
            const answer = await answerElicitation(params as ElicitParams, this.confirm);
            this.transport.resetPendingTimers();
            return answer;
        });

        // Step 1: negotiate protocol version and exchange capabilities.
        // Form elicitation is always announced, with or without a terminal:
        // a server that wants a human yes must not fall back to asking the
        // caller, so without a terminal the answer is a decline.
        const response = await this.transport.request("initialize", {
            protocolVersion:    PROTOCOL_VERSIONS[0],
            capabilities:       { elicitation: { form: {} } },
            clientInfo: { name: "raven-nest-client", version: pkg.version },
        });

        const result = this.unwrap<InitialiseResult>(response);

        // The server echoes our version when it supports it, and otherwise
        // answers with one it prefers. Outside the list it chose a protocol we
        // don't implement, so fail fast instead of proceeding over an unknown
        // wire contract.
        if (!(PROTOCOL_VERSIONS as readonly string[]).includes(result.protocolVersion)) {
            throw new Error(
                `Server negotiated MCP protocol ${result.protocolVersion}, but this ` +
                `client only supports ${PROTOCOL_VERSIONS.join(", ")}. ` +
                `Update the client to match the server.`,
            );
        }

        // Step 2: tell the server we're ready (notification = no response expected)
        await this.transport.notify("notifications/initialized");

        return result;
    }

    /** Fetch every tool the server exposes, with names, descriptions, and schemas.
     *  Results are cached after the first call; disconnect() clears the cache. */
    async listTools(): Promise<ToolListResult> {
        // Return cached tools if available to avoid redundant round-trips
        if (this.cachedTools) return { tools: this.cachedTools };

        const response      = await this.transport.request("tools/list");
        const result        = this.unwrap<ToolListResult>(response);
        this.cachedTools    = result.tools;
        return result;
    }

    /** Invoke a server tool by name.
     *  `args` maps directly to the tool's inputSchema properties.
     *  Every call carries a progressToken: the server reports progress only
     *  for a request that asks for it, and those reports are what keep a
     *  long scan from hitting the request timeout. */
    async callTool(name: string, args?: Record<string, unknown>): Promise<ToolCallResult> {
        const response = await this.transport.request("tools/call", {
            name,
            arguments: args ?? {},
            _meta: { progressToken: ++this.progressSeq },
        });
        return this.unwrap<ToolCallResult>(response);
    }

    /** Shut down the transport and kill the server process.
     *  Also clears the tool cache since the server is no longer running. */
    async disconnect(): Promise<void> {
        this.cachedTools = null;
        await this.transport.stop();
    }

    /** Extract the result from a JSON-RPC response, or throw on error.
     *  Generic parameter T lets callers get typed results without extra casts. */
    private unwrap<T>(response: JsonRpcResponse): T {
        if (isJsonRpcError(response)) {
            throw new Error(`MCP error ${response.error.code}: ${response.error.message}`);
        }
        return response.result as T;
    }
}
