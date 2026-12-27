# Set up the terminal client

[Home](../README.md) · [Docker](#docker) · [Local server](#local-server) · [Standalone client](#standalone-client) · [Troubleshooting](#troubleshooting)

The client is the part you type into. The server owns the files and runs the tools. Match release numbers when installing both. Examples use a Unix shell.

Install [Git](https://git-scm.com/downloads) and [Bun](https://bun.sh) 1.3 or later. Skip the first two lines if you already opened the client folder.

```sh
git clone https://github.com/tidynest/raven-nest-client.git
cd raven-nest-client
bun install --frozen-lockfile
bun run index.ts --version
bun run index.ts --help
```

Those checks work without a server. Now choose one server below. An `export` applies to this terminal and programs you start from it. Repeat it in a new terminal. To keep a setting, write the line in a file named `.env` in the client folder, without the word `export`. Git ignores that file.

## Docker

[Install Docker](https://docs.docker.com/get-started/get-docker/) and start it. You do not need Rust. For client 0.5.1:

```sh
docker version
docker pull ghcr.io/tidynest/raven-nest-mcp:0.5.1
export RAVEN_SERVER="docker run --rm -i --init -v raven-nest-data:/var/lib/raven-nest ghcr.io/tidynest/raven-nest-mcp:0.5.1"
bun run index.ts call list_findings
```

An empty list is fine. `-i` keeps the input open. `--init` helps Docker stop the server when you quit. `--rm` removes the stopped container. The named volume after `-v` keeps data between runs. Keep it private. For a disposable session, omit `-v` and the following volume argument together.

For a custom config, follow the [server setup](https://github.com/tidynest/raven-nest-mcp/blob/main/docs/INSTALL.md). Mount the file at `/etc/raven-nest/config.toml` inside Docker. `RAVEN_CONFIG` set on your computer has no effect on a Docker server, because Docker does not pass it into the container.

## Local server

[Install the server](https://github.com/tidynest/raven-nest-mcp/blob/main/docs/INSTALL.md). If it is on your command search path, try `bun run index.ts list`. To select a specific build, replace the example paths with real files:

```sh
export RAVEN_SERVER=/opt/raven/bin/raven-server
export RAVEN_CONFIG="$HOME/.config/raven-nest/config.toml"
bun run index.ts list
```

Omit the second line if you have no custom config. Use `unset RAVEN_SERVER RAVEN_CONFIG` to clear both overrides.

1. `RAVEN_SERVER` takes priority. It can name a single existing file, even with spaces. A full command splits at whitespace. It cannot interpret embedded quotes or shell operators. Use an executable wrapper script for complex arguments.
2. Without it, the client tries `../raven-nest-mcp/target/release/raven-server` relative to the source checkout. Next it searches `PATH`, then `$CARGO_TARGET_DIR/release/raven-server` if set.
3. An explicit `RAVEN_CONFIG` wins. For a simple binary path the client also checks for `config/default.toml` two directories above the binary's folder. If found, it passes that file to the server. Otherwise the server uses its own search order. Check the file before use: the source example includes sudo settings.

## Standalone client

Run `bun run compile` in the client folder. Copy `raven-nest-client` to a compatible machine. It includes Bun, not the server. Set `RAVEN_SERVER` there and run `./raven-nest-client list`. Replace `bun run index.ts` with `./raven-nest-client` in any [command](COMMANDS.md).

## Troubleshooting

- **No server found:** check `RAVEN_SERVER` in the terminal you use to launch the client. A URL will not work. The client starts a process, not a web connection.
- **A result appears but the client hangs:** check that `--init` comes before the image name, especially on older clients. The updated client closes the input stream before stopping Docker.
- **Missing findings:** use the same volume and select the same engagement. A new process does not remember the previous selection.
- **No report on your computer:** the path belongs to the server. See [copy a report](COMMANDS.md#copy-a-report).
- **Unreadable colours:** add `--no-color` or set `export NO_COLOR=1`. Use `unset NO_COLOR` to restore colours.
- **Server logs are hidden:** The client runs the server quietly by default, so only warnings and errors show. Set `export RUST_LOG=info` for its full startup and per-request logs, or a module filter such as `RUST_LOG=raven_server=debug`. For a Docker server, put `-e RUST_LOG=info` inside the `RAVEN_SERVER` command instead, because variables on your computer do not reach the container.
