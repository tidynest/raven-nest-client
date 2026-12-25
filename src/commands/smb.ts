// src/commands/smb.ts
// Deterministic SMB/AD sweep: enumerate with enum4linux_ng, then, only when a
// login is supplied, run one read-only netexec action. A fixed pipeline the
// operator triggers - NOT an agentic loop. netexec is gated off on the server
// by default, so stage 2 fails cleanly until it is enabled.

import type { RavenHelpers } from "../client/helpers";

/** A login pulled from the command line: a username plus a password or hash. */
export interface SmbCreds { username?: string; password?: string; hash?: string; }

/** Read user=/username=, pass=/password= and hash= from the command parts.
 *  Splits on the first "=" only, so a secret may itself contain "=". Both a
 *  username and one secret are needed before the credentialed stage runs. */
export function parseSmbCreds(parts: string[]): SmbCreds {
    const out: SmbCreds = {};
    for (const p of parts.slice(2)) {
        const i = p.indexOf("=");
        if (i < 0) continue;
        const k = p.slice(0, i);
        const v = p.slice(i + 1);
        if (k === "user" || k === "username") out.username = v;
        else if (k === "pass" || k === "password") out.password = v;
        else if (k === "hash") out.hash = v;
    }
    return out;
}

// ── The one decision worth tuning yourself ──────────────────────────────────
/** The read-only netexec action for the credentialed stage. Default "shares"
 *  lists what the login can read. Other read-only choices: "users", "groups",
 *  "pass-pol", "sessions", "loggedon", "disks", or "auth" to only confirm the
 *  login. netexec refuses anything that executes a command or module.
 *
 *  TODO(you): pick the action your internal tests start from. */
export function netexecAction(): string {
    return "shares";
}

/** Run the SMB pipeline against a single host.
 *  Stage 1: enum4linux_ng. Stage 2 (only with a login): one netexec action. */
export async function handleSmbCommand(
    helpers: RavenHelpers,
    parts:   string[],
    c:       Record<string, string>,
): Promise<void> {
    const target = parts[1];
    if (!target) {
        console.log(`${c.label}Usage:${c.reset} smb TARGET [user=NAME pass=SECRET | hash=NTLM]. Try smb 127.0.0.1.
  TARGET: one host or IP you may test, not a range.
  With a login, it adds one read-only netexec check. netexec is off until the server enables it.`);
        return;
    }

    // Stage 1 - anonymous enumeration of shares, users, groups and policy.
    console.log(`${c.label}[smb]${c.reset} enum4linux_ng ${target}`);
    try {
        console.log(await helpers.callText("run_enum4linux_ng", { target }));
    } catch (err) {
        console.log(`${c.err}enum4linux_ng failed:${c.reset} ${(err as Error).message}`);
    }

    // Stage 2 - credentialed and read-only, only when a login is given. No
    // login means we stop here by design, not by failure.
    const { username, password, hash } = parseSmbCreds(parts);
    if (!username || (!password && !hash)) {
        console.log(`${c.dim}No login given (user= with pass= or hash=) - stopping after enumeration.${c.reset}`);
        return;
    }
    const action = netexecAction();
    console.log(`\n${c.label}[smb]${c.reset} netexec ${target} smb ${action} (read-only, as ${username})`);
    try {
        const args: Record<string, unknown> = { protocol: "smb", target, username, action };
        if (password) args.password = password;
        else if (hash) args.hash = hash;
        console.log(await helpers.callText("run_netexec", args));
    } catch (err) {
        console.log(`${c.err}netexec failed:${c.reset} ${(err as Error).message}`);
    }

    console.log(`\n${c.ok}[smb] done.${c.reset} Save findings before you pivot.`);
}
