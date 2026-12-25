// src/commands/web.ts
// Deterministic web sweep: fingerprint with whatweb, crawl with katana, then
// run a template scan with nuclei. A fixed pipeline the operator triggers with
// one command - NOT an agentic loop. The server owns each tool; web only
// chains them, and one failing stage never aborts the rest.

import type { RavenHelpers } from "../client/helpers";

/** Turn a bare host or IP into an http(s) URL. An explicit scheme is kept; a
 *  bare host defaults to http://, the same assumption recon makes for a web
 *  port without TLS. */
export function toWebUrl(input: string): string {
    return /^https?:\/\//i.test(input) ? input : `http://${input}`;
}

// ── The one decision worth tuning yourself ──────────────────────────────────
/** The nuclei severity floor for the sweep. Default "high" keeps output small,
 *  which matters against a server with a context budget set: a noisy stage
 *  eats the budget the later stages need. Return "medium" for a middle ground,
 *  or "" to scan every severity, when you have the budget for it.
 *
 *  TODO(you): set this to the severity your engagements act on. */
export function nucleiSeverity(): string {
    return "high";
}

/** Run the web pipeline against a single target.
 *  Stage 1: whatweb. Stage 2: katana. Stage 3: nuclei at the severity floor. */
export async function handleWebCommand(
    helpers: RavenHelpers,
    parts:   string[],
    c:       Record<string, string>,
): Promise<void> {
    const raw = parts[1];
    if (!raw) {
        console.log(`${c.label}Usage:${c.reset} web TARGET. Try web 127.0.0.1.
  TARGET: one host, IP or URL you may test. A bare host becomes http://host.
  It runs whatweb, then katana, then nuclei against that one target.`);
        return;
    }
    const url = toWebUrl(raw);

    // Stage 1 - fingerprint the technology behind the site.
    console.log(`${c.label}[web]${c.reset} whatweb ${url}`);
    try {
        console.log(await helpers.callText("run_whatweb", { target: url }));
    } catch (err) {
        console.log(`${c.err}whatweb failed:${c.reset} ${(err as Error).message}`);
    }

    // Stage 2 - crawl for endpoints. The list is for you to read: pick the
    // pages that take input and test them by hand with http_request, dalfox or
    // sqlmap. The nuclei stage below scans the host, not this list.
    console.log(`\n${c.label}[web]${c.reset} katana ${url}`);
    try {
        console.log(await helpers.callText("run_katana", { target: url }));
    } catch (err) {
        console.log(`${c.err}katana failed:${c.reset} ${(err as Error).message}`);
    }

    // Stage 3 - template scan at the chosen severity floor.
    const sev = nucleiSeverity();
    console.log(`\n${c.label}[web]${c.reset} nuclei ${url}${sev ? ` (${sev})` : ""}`);
    try {
        const args: Record<string, unknown> = { target: url };
        if (sev) args.severity = sev;
        console.log(await helpers.callText("run_nuclei", args));
    } catch (err) {
        console.log(`${c.err}nuclei failed:${c.reset} ${(err as Error).message}`);
    }

    console.log(`\n${c.ok}[web] done.${c.reset} Save findings before you pivot.`);
}
