// src/cli-errors.ts
// Turns a server or transport failure into one short line that says how to fix
// it. The server's own error text usually explains what went wrong; this module
// adds the next step the server cannot know, such as which config to edit,
// which client command to run, or how to start the server.
//
// Pure and colour-free, so it is easy to test; index.ts adds the colour. Rules
// match on the words in the message, never on a hard-coded list of tools, so
// the hints keep working as the server grows new tools.

/** Where the failure happened. It picks the rule set and the fallback hint. */
export type Phase = "connect" | "call";

/** One rule: when `test` matches the failure text, show `hint` as the fix. */
interface Rule {
    test: RegExp;
    hint: string;
}

// Failures from a tool call. First match wins, so the list runs from the most
// specific cause to the least. Every hint is a next step the person can take.
const CALL_RULES: Rule[] = [
    {
        test: /unknown tool|tool not found|no such tool/i,
        hint: "That tool name is not on this server. Run list to see the exact names. At the prompt, Tab completes a name after call or describe.",
    },
    {
        test: /out of scope|authorization boundary/i,
        hint: "The target is outside the engagement scope the server enforces. Add it to the server config [scope] allowlist, under allowed_domains or allowed_cidrs, or choose an in-scope target. The client never retries a blocked target.",
    },
    {
        test: /tool not allowed/i,
        hint: "The server will not run that binary. It is missing on the server host, or absent from the allowed_tools list. Install it on the server, or add it to allowed_tools. A few tools use a differently named binary. run_testssl needs testssl.sh, run_enum4linux_ng needs enum4linux-ng, run_netexec needs nxc, ping_target needs ping.",
    },
    {
        test: /metasploit is disabled/i,
        hint: "Metasploit tools are off. Set [metasploit] enabled = true in the server config, start msfrpcd, then reconnect.",
    },
    {
        test: /netexec is disabled/i,
        hint: "run_netexec is off by default. Set [netexec] enabled = true in the server config, then reconnect.",
    },
    {
        test: /raw socket|needs? root|privileg/i,
        hint: "This scan needs raw-socket access on the server. Give the server the capability, add the tool to sudo_tools, or list its binary in raw_socket_tools. masscan, and nmap with scan_type os or vuln, need this.",
    },
    {
        test: /msfrpcd|metasploit rpc|rpc (error|login|connect)/i,
        hint: "The server could not reach Metasploit's RPC daemon. Start msfrpcd, and check that the [metasploit] host, port and password in the server config match it.",
    },
    {
        test: /must be under|output directory|\/usr\/share|no such file|seclists|does not exist/i,
        hint: "File paths are checked on the server, not on your machine. They must point at a file that exists under the server output directory, or under /usr/share or /usr/lib. Copy the wordlist or hash file there, or install SecLists on the server host.",
    },
    {
        test: /unknown field|unexpected field|unknown variant|deny_unknown/i,
        hint: "The server does not know one of the field names you sent. Check the spelling, and run describe with the tool name for the exact fields. The server accepts only the fields it declares.",
    },
    {
        test: /use one of|unknown (scan_type|severity|aggression|protocol|action|format|tuning|enumerate)/i,
        hint: "A value is not one the tool accepts. The message lists the allowed values. Run describe with the tool name to see every field's choices.",
    },
    {
        test: /missing field|is required|required field/i,
        hint: "A required field is missing. Run describe with the tool name to see which fields are required, then add each one as name=value.",
    },
    {
        test: /uuid|valid id/i,
        hint: "That ID is not valid. Copy it exactly from the scans or findings list.",
    },
    {
        test: /timed out|timeout/i,
        hint: "The call passed its deadline. Raise timeout_secs for a slow tool, or run it in the background with scan launch TOOL TARGET, then read it with scan status and scan results.",
    },
    {
        test: /cancelled by the client/i,
        hint: "The client cancelled the call, so nothing finished. Run it again, and use a background scan for long jobs with scan launch TOOL TARGET.",
    },
    {
        test: /failed \(exit \d+\)/i,
        hint: "The tool ran on the server but exited with an error, and its output is above. Check the target is reachable with call ping_target target=HOST, confirm the service matches the tool, and run describe with the tool name for the options.",
    },
];

// Failures while starting or connecting to the server.
const CONNECT_RULES: Rule[] = [
    {
        test: /server not found|not started|no such file|enoent|cannot find/i,
        hint: "There is no server to launch. Set RAVEN_SERVER to a raven-server binary or a docker run command, build the server with cargo build --release in a raven-nest-mcp checkout, or put raven-server on PATH. See docs/SETUP.md.",
    },
    {
        test: /closed the connection|transport stopped|\bclosed\b|exited|broken pipe/i,
        hint: "The server started but stopped before the handshake. The usual causes are a RAVEN_CONFIG path that does not exist, since the server refuses a missing config file, a missing dependency, or a Docker image that failed to start. Read the server's own error above, check RAVEN_CONFIG, and try the server command on its own.",
    },
    {
        test: /protocol/i,
        hint: "The client and server speak different MCP protocol versions. Update both so their version numbers match. They are released in lockstep.",
    },
];

/** The fix line for a failure message. `phase` selects the rule set and the
 *  fallback, so the hint fits whether the client was connecting or calling a
 *  tool. It always returns something actionable, so a failure never leaves the
 *  person without a next step. */
export function fixHint(message: string, phase: Phase = "call"): string {
    const rules = phase === "connect" ? CONNECT_RULES : CALL_RULES;
    const hit = rules.find(rule => rule.test.test(message));
    if (hit) return hit.hint;
    return phase === "connect"
        ? "Could not reach the server. Confirm RAVEN_SERVER points at a working raven-server or docker run command, then follow docs/SETUP.md."
        : "Run describe with the tool name to check its fields, and list to confirm the name is spelled right. For a remote target, confirm it is in the engagement scope.";
}
