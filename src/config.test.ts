// src/config.test.ts
// Which RAVEN_CONFIG the client hands the server. Servers after 0.4.2 refuse to
// start on a RAVEN_CONFIG that names a missing file, so the guessed path must
// only be passed on when the file is there.

import { describe, test, expect } from "bun:test";
import { resolveServerBin, resolveServerConfig } from "./config";

const BIN = "/srv/raven-nest-mcp/target/release/raven-server";
const GUESS = "/srv/raven-nest-mcp/config/default.toml";
const present = () => true;
const absent = () => false;

describe("resolveServerConfig", () => {
    test("guesses the server project's config when that file exists", () => {
        expect(resolveServerConfig(BIN, undefined, present)).toBe(GUESS);
    });

    test("passes nothing when the guessed file is missing", () => {
        expect(resolveServerConfig(BIN, undefined, absent)).toBeUndefined();
    });

    test("passes an explicit RAVEN_CONFIG on without checking it", () => {
        expect(resolveServerConfig(BIN, "/etc/raven.toml", absent)).toBe("/etc/raven.toml");
    });

    test("never guesses for a wrapper command or a bare name", () => {
        const docker = "docker run --rm -i ghcr.io/tidynest/raven-nest-mcp:latest";
        expect(resolveServerConfig(docker, undefined, present)).toBeUndefined();
        expect(resolveServerConfig("raven-server", undefined, present)).toBeUndefined();
    });
});

describe("resolveServerBin", () => {
    const none = () => null;

    test("RAVEN_SERVER wins without looking anywhere else", () => {
        expect(resolveServerBin({ RAVEN_SERVER: "/opt/raven-server" }, absent, none).bin)
            .toBe("/opt/raven-server");
    });

    test("the sibling checkout comes first when it has a build", () => {
        const found = resolveServerBin({}, (p) => p.includes("raven-nest-mcp/target/release"), () => "/usr/bin/raven-server");
        expect(found.bin).toContain("raven-nest-mcp/target/release/raven-server");
    });

    test("falls back to PATH, then to CARGO_TARGET_DIR", () => {
        expect(resolveServerBin({}, absent, () => "/usr/bin/raven-server").bin)
            .toBe("/usr/bin/raven-server");
        const shared = resolveServerBin(
            { CARGO_TARGET_DIR: "/cache/target" },
            (p) => p === "/cache/target/release/raven-server",
            none,
        );
        expect(shared.bin).toBe("/cache/target/release/raven-server");
    });

    test("names every place it tried when nothing is there", () => {
        const { bin, tried } = resolveServerBin({ CARGO_TARGET_DIR: "/cache/target" }, absent, none);
        expect(bin).toContain("raven-nest-mcp/target/release/raven-server");
        expect(tried).toEqual([bin, "raven-server on PATH", "/cache/target/release/raven-server"]);
    });
});
