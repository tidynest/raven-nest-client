// src/commands/smb.test.ts
// Unit tests for the credential parser and the action choice in the SMB sweep.
// The handler itself drives the live server, so it is not exercised here.

import { describe, test, expect } from "bun:test";
import { parseSmbCreds, netexecAction } from "./smb";

describe("smb sweep helpers", () => {
    test("reads user and pass", () => {
        const creds = parseSmbCreds(["smb", "host", "user=admin", "pass=secret"]);
        expect(creds.username).toBe("admin");
        expect(creds.password).toBe("secret");
        expect(creds.hash).toBeUndefined();
    });

    test("accepts the username alias and a hash", () => {
        const creds = parseSmbCreds(["smb", "host", "username=svc", "hash=aad3b435"]);
        expect(creds.username).toBe("svc");
        expect(creds.hash).toBe("aad3b435");
        expect(creds.password).toBeUndefined();
    });

    test("splits on the first = so a secret may contain =", () => {
        const creds = parseSmbCreds(["smb", "host", "pass=a=b=c"]);
        expect(creds.password).toBe("a=b=c");
    });

    test("ignores the command, the target and tokens without =", () => {
        const creds = parseSmbCreds(["smb", "host", "garbage", "user=admin"]);
        expect(creds.username).toBe("admin");
        expect(creds.password).toBeUndefined();
    });

    test("action is a read-only netexec action", () => {
        expect(["auth", "shares", "users", "groups", "loggedon", "sessions", "disks", "pass-pol"])
            .toContain(netexecAction());
    });
});
