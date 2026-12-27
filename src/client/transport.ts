// src/client/transport.ts
// Stdio transport - spawns the Rust MCP server binary and speaks JSON-RPC 2.0
// over its stdin/stdout pipes. Each request gets a unique ID; the readLoop
// matches incoming responses to their waiting Promises via the pending Map.

import type { Subprocess } from "bun";
import {
    JSONRPC_VERSION,
    METHOD_NOT_FOUND,
    type JsonRpcRequest,
    type JsonRpcResponse,
    type JsonRpcMessage,
} from "../types";
import { SERVER_CONFIG, SERVER_SEARCHED } from "../config";

/** Default request deadline: the server's 600 s tool timeout plus a margin. */
export const DEFAULT_TIMEOUT_MS = 610_000;

export class StdioTransport {
    // The child process handle - null until start() is called
    private proc: Subprocess<"pipe", "pipe", "inherit"> | null = null;

    // Monotonically increasing counter so every request gets a unique id
    private requestId = 0;

    // Maps request ids to Promise callbacks. When readLoop receives a response
    // whose id matches a pending entry, it resolves that Promise and deletes it.
    private pending = new Map<
        string | number,
        {
            resolve: (value: JsonRpcResponse) => void;
            reject: (error: Error) => void;
            timer: ReturnType<typeof setTimeout>;
        }
    >();

    // Optional callback for server-initiated notifications (no id field).
    // Set via onNotification() - null means notifications are silently dropped.
    private notificationHandler?: (method: string, params?: Record<string, unknown>) => void;

    // Optional callback for requests the server sends us. It resolves to the
    // result, or to undefined for a method this client does not implement.
    private requestHandler?: (method: string, params?: Record<string, unknown>) => Promise<unknown>;

    // How long a request may go without a response or a progress
    // notification, in milliseconds. The server's default_timeout_secs is
    // 600, so the client waits ten seconds longer: a scan that hits the
    // server's limit then reports the server's own timeout error.
    private defaultTimeout = DEFAULT_TIMEOUT_MS;

    /** Creates a new transport instance pointing at the given server binary.
     *  Does not spawn the process yet - call start() to do that.
     *  Optional timeout overrides the default per-request deadline (DEFAULT_TIMEOUT_MS). */
    constructor(private binPath: string, timeout?: number) {
        if (timeout !== undefined) this.defaultTimeout = timeout;
    }

    /** Spawn the Rust binary and kick off the background stdout reader.
     *  All three stdio channels are piped so we own the full data flow. */
    async start(): Promise<void> {
        // binPath is either a plain binary path or a wrapper command
        // (e.g. `docker run --rm -i --init <image>`). A real file is spawned as-is so
        // paths with spaces work; otherwise the string is split on whitespace
        // into argv. A bare name (no "/") is left for PATH resolution.
        const whole = this.binPath.trim();
        const isFile = await Bun.file(whole).exists();
        const argv = isFile ? [whole] : whole.split(/\s+/);
        if (!isFile && argv.length === 1 && whole.includes("/")) {
            throw new Error(
                `Server not found: ${whole}\n` +
                `Looked at: ${SERVER_SEARCHED.join(", ")}.\n` +
                `Set RAVEN_SERVER to the raven-server binary path, or a launch ` +
                `command like "docker run --rm -i --init ghcr.io/tidynest/raven-nest-mcp:latest".`,
            );
        }

        // Inject RAVEN_CONFIG only when there is a config to name: one the user
        // set, or the server project's own file next to a local binary. In every
        // other case the server runs its own lookup (see resolveServerConfig).
        const env: Record<string, string | undefined> = { ...process.env };
        if (SERVER_CONFIG) env.RAVEN_CONFIG = SERVER_CONFIG;

        // Quiet the server's own logs by default so results are readable. The
        // server logs at info unless RUST_LOG says otherwise (tracing EnvFilter),
        // which buries each result under startup and per-request lines. warn keeps
        // genuine warnings and errors; rmcp::service=error drops the framework's
        // duplicate of each tool error the client already prints with a fix hint.
        // An explicit RUST_LOG wins, so RUST_LOG=info turns the full logs back on.
        if (env.RUST_LOG === undefined) env.RUST_LOG = "warn,rmcp::service=error";

        this.proc = Bun.spawn(argv, {
            stdin: "pipe",     // we write JSON-RPC requests here
            stdout: "pipe",    // server writes JSON-RPC responses here
            stderr: "inherit", // server diagnostics pass straight to our terminal
            env,
        });

        // Fire-and-forget: readLoop runs in the background for the lifetime
        // of the process, resolving Promises as responses arrive.
        //
        // `void` tells the IDE this is intentionally unawaited. Similar to
        // Rust's `let _ = ...` pattern for ignoring a value on purpose.
        void this.readLoop();
    }

    /** Send a JSON-RPC request and wait for the matching response.
     *  Returns a Promise that readLoop will resolve when the server replies. */
    async request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
        if (!this.proc) throw new Error("Transport not started");

        const id = ++this.requestId;
        const msg: JsonRpcRequest = {
            jsonrpc: JSONRPC_VERSION,
            id,
            method,
            // Only include params key when caller supplied arguments
            ...(params !== undefined && {params}),
        };

        // Newline-delimited JSON - one complete message per line
        const payload = JSON.stringify(msg) + "\n";
        this.proc.stdin.write(payload);
        this.proc.stdin.flush();

        // The timer races the response, like Rust's `tokio::time::timeout`
        // around a `oneshot::Receiver`. readLoop clears it when the reply comes.
        return new Promise((resolve, reject) => {
            const entry = {resolve, reject, timer: undefined as unknown as ReturnType<typeof setTimeout>};
            this.pending.set(id, entry);
            this.armTimer(id, entry);
        });
    }

    /** (Re)start the deadline for one pending request. When it fires, the
     *  entry is dropped, the server is sent `notifications/cancelled` so it
     *  can stop the scan, and the caller's promise is rejected. */
    private armTimer(
        id: number | string,
        entry: { reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> },
    ): void {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => {
            this.pending.delete(id);
            void this.notify("notifications/cancelled", {
                requestId: id,
                reason: `client timed out after ${this.defaultTimeout}ms`,
            }).catch(() => {});
            entry.reject(new Error(`Request ${id} timed out after ${this.defaultTimeout}ms`));
        }, this.defaultTimeout);
    }

    /** Send a JSON-RPC notification - fire-and-forget, no id field, no response.
     *  MCP uses this for "notifications/initialised" after the handshake. */
    async notify(method: string, params?: Record<string, unknown>): Promise<void> {
        if (!this.proc) throw new Error("Transport not started");

        // Notifications omit the `id` field - the server must not reply
        const msg = {
            jsonrpc: JSONRPC_VERSION,
            method,
            ...(params !== undefined && {params}),
        };

        const payload = JSON.stringify(msg) + "\n";
        this.proc.stdin.write(payload);
        this.proc.stdin.flush();
    }

    private rejectPending(message: string): void {
        for (const { reject, timer } of this.pending.values()) {
            clearTimeout(timer);
            reject(new Error(message));
        }
        this.pending.clear();
    }

    /** Close stdin first so a wrapper such as Docker can forward EOF. */
    async stop(): Promise<void> {
        const proc = this.proc;
        this.proc = null;
        this.rejectPending("Transport stopped");
        if (!proc) return;

        const terminate = setTimeout(() => proc.kill(), 1500);
        const force = setTimeout(() => proc.kill("SIGKILL"), 3000);
        try {
            try {
                await proc.stdin.end();
            } catch {
                // The server may already have closed its side of the pipe.
            }
            await proc.exited;
        } finally {
            clearTimeout(terminate);
            clearTimeout(force);
        }
    }

    /** Reset the timeout timer on all pending requests. Called when a progress
     *  notification arrives so long-running tools (nmap, nikto, sqlmap) don't
     *  timeout while actively reporting progress. Each call restarts the full
     *  timeout window for every in-flight request. */
    resetPendingTimers(): void {
        for (const [id, entry] of this.pending) this.armTimer(id, entry);
    }

    /** Register a callback for server-initiated notifications.
     *  The server sends progress updates via "notifications/progress"
     *  during long-running tool executions. */
    onNotification(handler: (method: string, params?: Record<string, unknown>) => void):
        void {
        this.notificationHandler = handler;
    }

    /** Register a callback for requests the server sends, such as
     *  "elicitation/create". Resolve to undefined for an unknown method. */
    onRequest(handler: (method: string, params?: Record<string, unknown>) => Promise<unknown>): void {
        this.requestHandler = handler;
    }

    /** Answer one server request: the handler's result, or an error when the
     *  method is not one we implement or the handler threw. A request left
     *  unanswered would hang the server's side of the call. */
    private async answer(request: JsonRpcRequest): Promise<void> {
        const child = this.proc;
        const reply = (body: object) => {
            if (this.proc !== child) return;
            this.proc?.stdin.write(JSON.stringify({ jsonrpc: JSONRPC_VERSION, id: request.id, ...body }) + "\n");
            this.proc?.stdin.flush();
        };
        try {
            const result = await this.requestHandler?.(request.method, request.params);
            if (result === undefined) {
                reply({ error: { code: METHOD_NOT_FOUND, message: `Method not found: ${request.method}` } });
            } else {
                reply({ result });
            }
        } catch (err) {
            reply({ error: { code: -32603, message: err instanceof Error ? err.message : String(err) } });
        }
    }

    /** Background loop: reads stdout chunks, splits on newlines, parses each
     *  line as JSON-RPC, and resolves the matching pending Promise.
     *
     *  Why a manual buffer? Bun streams deliver arbitrary byte chunks -
     *  a single chunk may contain half a line, one line, or several.
     *  We accumulate into `buffer` and extract complete lines. */
    private async readLoop(): Promise<void> {
        if (!this.proc?.stdout) return;

        const decoder = new TextDecoder();
        const proc = this.proc;
        const reader = proc.stdout.getReader();
        let buffer = "";

        try {
            while (true) {
                const {done, value} = await reader.read();
                if (done || this.proc !== proc) break;  // server closed stdout (process exiting)

                // Append chunk; { stream: true } handles multibyte characters
                // that might be split across chunk boundaries
                buffer += decoder.decode(value, {stream: true});

                // Extract every complete line from the buffer
                let newlineIdx: number;
                while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
                    const line = buffer.slice(0, newlineIdx).trim();
                    buffer = buffer.slice(newlineIdx + 1);

                    if (!line) continue;  // skip blank lines between messages

                    try {
                        const response = JSON.parse(line) as JsonRpcMessage;

                        // Dispatch server-initiated notifications (no id field).
                        // These are progress ticks, log messages, etc.
                        if (!("id" in response)) {
                            this.notificationHandler?.(response.method, response.params);
                            continue;
                        }

                        // A request from the server carries a method as well as
                        // an id. Its id comes from the server's own counter and
                        // can equal one of ours, so it must never reach the
                        // pending lookup below.
                        if ("method" in response) {
                            void this.answer(response).catch(() => this.rejectPending("Server closed the connection"));
                            continue;
                        }

                        // Skip error responses with null id (parse errors, etc.)
                        if (response.id == null) continue;

                        // Look up and resolve the Promise that request() created
                        const pending = this.pending.get(response.id);
                        if (pending) {
                            clearTimeout(pending.timer);
                            this.pending.delete(response.id);
                            pending.resolve(response);
                        }
                    } catch (err) {
                        // Log but don't rethrow - one malformed line shouldn't kill the read loop
                        console.error("Failed to parse server output:", err);
                    }
                }
            }
        } finally {
            reader.releaseLock();
            if (this.proc === proc) this.rejectPending("Server closed the connection");
        }
    }
}
