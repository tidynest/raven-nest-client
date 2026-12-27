// src/commands/chain.ts
// Shared helpers for the deterministic chain commands (recon, web, smb). Each
// chain runs several server tools in a fixed order and must keep going when one
// stage fails, so a failed stage prints its error and the one-line fix hint and
// the chain moves on. Keeping that here gives all three commands one failure
// format, and one place to change it.

import type { RavenHelpers } from "../client/helpers";
import { fixHint } from "../cli-errors";

/** Run one stage of a chain and return its text output, or null when the tool
 *  failed. On failure it prints the stage label, the error, and the fix hint,
 *  so the caller only decides whether the chain can continue. `label` is the
 *  short name shown to the operator ("whatweb"); `tool` is the MCP tool name
 *  ("run_whatweb"). */
export async function stageText(
    helpers: RavenHelpers,
    c:       Record<string, string>,
    label:   string,
    tool:    string,
    args:    Record<string, unknown>,
): Promise<string | null> {
    try {
        return await helpers.callText(tool, args);
    } catch (err) {
        const msg = (err as Error).message;
        console.log(`${c.err}${label} failed:${c.reset} ${msg}`);
        console.log(`${c.dim}${fixHint(msg)}${c.reset}`);
        return null;
    }
}

/** Run one stage whose output the operator only reads: call the tool and print
 *  its text, or print the failure and fix hint. A thin wrapper over stageText
 *  for the common case where the chain does not parse the output itself. */
export async function printStage(
    helpers: RavenHelpers,
    c:       Record<string, string>,
    label:   string,
    tool:    string,
    args:    Record<string, unknown>,
): Promise<void> {
    const out = await stageText(helpers, c, label, tool, args);
    if (out !== null) console.log(out);
}
