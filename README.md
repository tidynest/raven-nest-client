# raven-nest-client

[![License: MIT](badges/license-mit.svg)](LICENSE)
[![Release](badges/release.svg)](https://github.com/tidynest/raven-nest-client/releases)
![MCP tools in the development server](badges/mcp-tools.svg)
[![Model Context Protocol](badges/mcp-client.svg)](https://modelcontextprotocol.io)

Use Raven Nest from a terminal. The client starts [the server](https://github.com/tidynest/raven-nest-mcp), sends your commands and shows the replies. You do not need an AI model.

The development server has 49 tools. The 0.5.0 image has 46. [Reporting changes](docs/COMMANDS.md#review-a-finding-development-server) require the development server.

## First run

Install [Bun 1.3 or later](https://bun.sh) and start Docker. In this directory, run:

```sh
bun install --frozen-lockfile
export RAVEN_SERVER="docker run --rm -i --init -v raven-nest-data:/var/lib/raven-nest ghcr.io/tidynest/raven-nest-mcp:0.5.0"
bun run index.ts list
```

You should see tool names. Run `bun run index.ts` to keep a session open, then type `help`. Use only systems you own or have written permission to assess.

## Guides

- [Setup, local server and standalone client](docs/SETUP.md)
- [Commands, examples and reports](docs/COMMANDS.md)
- [Tool index](https://github.com/tidynest/raven-nest-mcp/blob/main/docs/TOOLS.md)
- [Troubleshooting](docs/SETUP.md#troubleshooting)
- [Development and tests](docs/DEVELOPMENT.md) · [Architecture](docs/architecture.md) · [MIT licence](LICENSE)
