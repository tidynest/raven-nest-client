# Terminal commands

[Home](../README.md) · [Setup](SETUP.md) · [One command](#one-command) · [Interactive session](#interactive-session) · [Chain several tools](#chain-several-tools) · [When the server refuses or asks](#when-the-server-refuses-or-asks) · [Field rules](#field-rules) · [Copy a report](#copy-a-report)

## One command

Run these in your normal terminal after [setup](SETUP.md). Each line starts a new server and closes it afterwards.

```sh
bun run index.ts --version
bun run index.ts --help
bun run index.ts --no-color list
bun run index.ts describe generate_report
bun run index.ts call list_findings
bun run index.ts call generate_report title="Weekly review" format=json
```

`list` shows registered names. Registration does not guarantee installation or permission. `describe` shows the server's fields without running the tool. `call` sends a request. Use the exact name from `list`.

The client waits up to 610 seconds without a reply or matching progress update. The server may stop a tool sooner.

For scripts, check the exit status before using the output:

- `0`: success, including `--help` and `--version`.
- `1`: connection failure, unknown tool, invalid typed value or failed tool call.
- `2`: invalid command syntax, such as a missing tool name or a field without `=`.

Diagnostics go to standard error. The connection banner, progress and timing all land there, so standard output carries only the tool's own result. That means `bun run index.ts call TOOL > out.txt` captures just the result. The result is plain text, sometimes with a trailing budget line from the server, not a JSON document. A closed server connection ends pending requests immediately.

## Interactive session

Run `bun run index.ts` or `bun run start`. Wait for `raven>`. Type these lines one at a time, without the prompt. This example writes a practice finding and a report.

```text
engagement set demo
engagements
finding save title=Review severity=info description="Check logs" target=demo tool=manual
findings
report title="Practice report" format=html
```

An engagement groups findings, reports and saved host information. It does not change authorisation. Use `engagement set demo` again after restarting. The shortcut updates the prompt. After a direct `call set_engagement`, use `engagement list` to refresh it.

| At the prompt | What to do |
| --- | --- |
| `help` | Show commands. Press Tab to complete names after `call` or `describe`. |
| `list`, `describe`, `call` | Use the terminal forms above without `bun run index.ts`. |
| `engagement list`, `engagements` | Check the active project. |
| `engagement set NAME` | Choose a name with letters, digits, dots, underscores or hyphens. No spaces. |
| `finding save` | Type it alone for the five required fields. For `cvss`, use a score from 0 to 10. Add any of `evidence`, `remediation`, `cvss`, `cve`, `owasp_category`, `scan_id` as name=value. |
| `findings` | List saved IDs. Severity is critical, high, medium, low or info. |
| `finding get ID` | Replace ID with the full finding ID. Read it before deleting. |
| `finding delete ID` | Remove that finding. There is no undo command. |
| `report` | Use the default title and Markdown, or add `title="My report"`, `format=json` or both. Formats: markdown (also md), html, json, sarif. |
| `scans`, `scan list` | List background jobs. Job IDs differ from finding IDs. |
| `scan status ID` | Check a job. Small results may appear here. |
| `scan results ID` | Read the first page. Add `offset=10000`, `limit=500` or both. Counts are characters. |
| `scan cancel ID` | Stop a running job. Check its status afterwards. |
| `scan launch TOOL TARGET` | Start a scan in the background, for example `scan launch nmap 127.0.0.1`. TOOL is nmap, nuclei, nikto, whatweb, testssl.sh, feroxbuster, sqlmap or masscan. Add `timeout_secs=300` at the end to stop it after 300 seconds. |
| `recon TARGET` | Run nmap on one host, then whatweb on each web server it finds, for example `recon 127.0.0.1`. Use an IP address or host name, without `http://`. |
| `web TARGET` | Fingerprint, crawl, then scan one web target: whatweb, then katana, then nuclei. Try `web 127.0.0.1`. |
| `smb TARGET` | Enumerate SMB, then a read-only netexec check when you add `user=` and `pass=` or `hash=`. Try `smb 127.0.0.1`. |
| `quit` | Stop the server. Finish background work first. A volume saves files, not running processes. |

`scan launch`, `recon`, `web` and `smb` contact the target. Only scan systems you own or have written permission to test.

Only `list`, `describe` and `call` work as one-shot commands. Use the prompt for shortcuts.

## Chain several tools

`recon`, `web` and `smb` run a fixed sequence of tools against one target. You trigger each one, and the client runs the stages in order and prints each result. No model drives this loop, so a chain spends no model context. On a small local model, that is the point: run the sweep here, save the findings, then let the model reason over the saved findings instead of driving each tool itself.

- `recon TARGET`: nmap service scan, then whatweb on each web port it finds.
- `web TARGET`: whatweb, then katana, then nuclei. A bare host becomes `http://host`.
- `smb TARGET`: enum4linux_ng, then one read-only netexec check when you add `user=` and `pass=` or `hash=`. netexec stays off until the server enables it.

Each stage is one tool call, so the server's output caps and, when set, its budget tracker apply to every stage. Keep the server's `context_budget` at 0 for these chains, or expect a long run to stop partway when the budget floor is reached. Save findings between steps, and only scan systems you own or have written permission to test.

## When the server refuses or asks

**It refuses.** If the server has a scope list, every tool rejects a target outside it, including `http_request`. The client shows the server's message, with the MCP code -32600, and does not try again. Treat it as a hard limit. The person who runs the server sets the [scope](https://github.com/tidynest/raven-nest-mcp/blob/main/docs/SETTINGS.md#permissions).

**It asks.** From version 0.5.0 the server asks for approval before `msf_exploit` runs. The client prints the question. Type `y` or `yes` to approve. Anything else is a no, and so is pressing Enter. The client declines without asking when it runs without a terminal, such as in a script or a pipe.

## Field rules

- Use spaces between fields and no spaces around `=`. Quote a value containing spaces. The prompt accepts single or double quotes.
- One-shot calls reject fields without `=`. Interactive shortcuts can skip them. Later values replace earlier ones for the same key. A second `=` inside a value stays there.
- Use digits for numbers. For switches, type `true` or `false`. Use lowercase. The client rejects other spellings instead of silently turning the switch off. Omit an optional field instead of typing `null`.
- The CLI sends simple values. Only `save_finding` accepts a JSON object in `custom_fields`. For other object fields, use an MCP app with structured inputs.

### Review a finding (development server)

These additions are not in the 0.5.1 image. Check `describe save_finding` for `template` before using them. Use `call` for the extra fields, not the shorter `finding` command.

At the Raven prompt, save a practice note. Copy its ID into the next lines in place of `ID`.

```text
call save_finding target=demo tool=manual template=missing-security-headers
call override_severity finding_id=ID severity=info reason="Training example"
call attach_evidence finding_id=ID name=review.txt content="Reviewed by owner"
call set_finding_status finding_id=ID status=remediated evidence="Owner confirmed the change"
call get_finding finding_id=ID
call generate_report format=html fail_on=high
```

The report counts only open findings at or above the chosen severity for this check. Read the summary. A reached threshold does not make the CLI exit with an error.

If the server allows `business_impact`, add `custom_fields='{"business_impact":"Delayed review"}'` when saving a new finding. Keep the outer single quotes. Each value inside must be text. The server rejects unknown names. Do not include secrets.

Avoid secrets in command history. The client inherits your environment. Keep reports and output private.

## Copy a report

Read the path in the report reply. For a local server, open that file. It is under the server's `output_dir`, which is `/tmp/raven-nest` unless the config names another folder. With the setup guide's Docker volume, replace `FILE` below with the path **after** `/var/lib/raven-nest/`, including any folders. Choose a new destination name to avoid overwriting an earlier report.

```sh
umask 077
docker run --rm -v raven-nest-data:/data:ro --entrypoint cat ghcr.io/tidynest/raven-nest-mcp:0.5.1 /data/FILE > review.html
```

Use the extension of your chosen format. The example reads the volume without changing it.
