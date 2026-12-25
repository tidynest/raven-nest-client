// src/commands/web.test.ts
// Unit tests for the pure helpers in the web sweep. The handler itself drives
// the live server, so it is covered by manual runs, not here.

import { describe, test, expect } from "bun:test";
import { toWebUrl, nucleiSeverity } from "./web";

describe("web sweep helpers", () => {
    test("adds http:// to a bare host or IP", () => {
        expect(toWebUrl("127.0.0.1")).toBe("http://127.0.0.1");
        expect(toWebUrl("example.com")).toBe("http://example.com");
    });

    test("keeps an explicit scheme and port", () => {
        expect(toWebUrl("https://example.com")).toBe("https://example.com");
        expect(toWebUrl("http://example.com:8080")).toBe("http://example.com:8080");
        expect(toWebUrl("HTTPS://EXAMPLE.COM")).toBe("HTTPS://EXAMPLE.COM");
    });

    test("severity is a comma list of levels nuclei accepts", () => {
        const valid = new Set(["info", "low", "medium", "high", "critical"]);
        const sev = nucleiSeverity();
        if (sev !== "") {
            for (const level of sev.split(",")) {
                expect(valid.has(level.trim())).toBe(true);
            }
        }
    });
});
