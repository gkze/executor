# Fork checks

The public export replaced the old E2E runner. These scenarios use its Lab server
launcher, isolated temporary data, and loopback fixtures. Run a named scenario
from the repository root after installing dependencies.

```sh
bun run apps:build
bun run web:build
bunx vitest run -c e2e/vitest.config.ts -t 'Local stdio MCP keeps'
```

See [the scenario titles](test-plan.ts) for the other filters. Server logs and MCP
transcripts go to `.local/e2e/`. Rebuild the apps package after changing its code
so the server executes the new bundle.
