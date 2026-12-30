import { expect, layer } from "@effect/vitest";
import { makeNormaliser, openAgent } from "@executor-js/lab";
import { Effect, FileSystem, Path, Schema } from "effect";
import { LocalLive, localServer } from "../support/local.ts";
import { stdioMcpUpstreamSource } from "../support/stdio-mcp-upstream.ts";
import { scenarios } from "../test-plan.ts";

const Created = Schema.Struct({
  app: Schema.Struct({ id: Schema.String, slug: Schema.String }),
  account: Schema.String,
});
const InputRequired = Schema.Struct({
  status: Schema.Literal("input-required"),
  requestId: Schema.String,
  elicitation: Schema.Struct({ message: Schema.String }),
});
const Resumed = Schema.Struct({ status: Schema.Literal("completed"), execution: Schema.Unknown });
const Source = Schema.Struct({
  files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
});
const Report = Schema.Struct({
  pid: Schema.Number,
  calls: Schema.Number,
  plain: Schema.NullOr(Schema.String),
  secret: Schema.NullOr(Schema.String),
  executorKeys: Schema.Array(Schema.String),
});
const Crashed = Schema.Struct({
  _tag: Schema.Literal("ToolCallFailed"),
  mcp: Schema.Struct({
    phase: Schema.Literal("call"),
    upstream: Schema.Struct({ code: Schema.Number, message: Schema.String }),
  }),
});
const Completed = Schema.Struct({
  status: Schema.Literal("completed"),
  value: Schema.Struct({ structuredContent: Report }),
});

layer(LocalLive, { excludeTestServices: true })("Local fork", (it) => {
  it.effect(scenarios.managed, () =>
    Effect.gen(function* () {
      const { start } = yield* localServer;
      const { request, send } = yield* start;
      const apps = yield* request(
        Schema.Array(Schema.Struct({ id: Schema.String, owner: Schema.String })),
        "/v1/apps",
      );
      const owner = "executor-local";
      const app = apps.find((item) => item.owner === owner)?.id;
      if (!app) return yield* Effect.die("Missing built-in Executor app");
      const { revision } = yield* request(
        Schema.Struct({ revision: Schema.Struct({ commit: Schema.NullOr(Schema.String) }) }),
        `/v1/apps/${app}/workspace`,
      );
      const files = [{ path: "index.ts", content: "export default {}" }];
      expect(
        (yield* send(`/v1/apps/${app}/commits`, {
          owner,
          expected: revision.commit,
          files,
          message: "Change app",
        })).status,
      ).toBe(403);
      expect((yield* send(`/v1/apps/${app}/activate`, { version: "dpl_synthetic" })).status).toBe(
        403,
      );
      const deploy = yield* send("/v1/apps/deploy", { owner, app, files });
      expect(deploy.status).toBe(404);
      expect(JSON.parse(deploy.text)).toMatchObject({ _tag: "AppNotFound", app });
    }).pipe(Effect.scoped),
  );

  it.effect(scenarios.stdio, () =>
    Effect.gen(function* () {
      const { start, directory, evidence } = yield* localServer;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = path.join(directory, "upstream.mjs");
      yield* fs.writeFileString(fixture, stdioMcpUpstreamSource);
      const first = yield* start;
      const { app, account } = yield* first.request(Created, "/v1/stdio-mcp-servers", {
        name: "Stdio fixture",
        command: process.execPath,
        args: [fixture],
        env: { FIXTURE_PLAIN: "plain value" },
        secrets: { FIXTURE_SECRET: "secret value" },
      });
      const source = `/v1/apps/${app.id}/source`;
      const provider = (instance: typeof first) =>
        instance.request(Source, source).pipe(
          Effect.map(({ files }) => {
            expect(JSON.stringify(files)).not.toContain(fixture);
            expect(JSON.stringify(files)).not.toContain("secret value");
            return files.find((file) => file.path === "provider.ts")?.content ?? "";
          }),
        );
      const original = yield* provider(first);
      const bridge = /\/stdio-mcp\/stdio_[0-9a-f]{32}/u.exec(original)?.[0];
      if (!bridge) return yield* Effect.die("Missing bridge");
      expect(original).toContain(first.server.url + bridge);
      expect((yield* first.send(bridge, {})).status).toBe(401);
      expect((yield* first.send(bridge, {}, { origin: first.server.url })).status).toBe(403);
      const payload = (tool: string) => ({
        app: app.id,
        tool,
        input: { accountId: account, input: {} },
      });
      const report = (instance: typeof first) =>
        instance
          .request(Completed, "/v1/tools/call", payload("report"))
          .pipe(Effect.map((result) => result.value.structuredContent));
      const before = yield* report(first);
      expect(before).toMatchObject({
        plain: "plain value",
        secret: "secret value",
        executorKeys: [],
      });
      const concurrent = yield* Effect.all(
        Array.from({ length: 4 }, () => report(first)),
        { concurrency: "unbounded" },
      );
      expect(concurrent.every((item) => item.pid === before.pid)).toBe(true);
      expect((yield* report(first)).calls).toBe(before.calls + 5);
      const exited = yield* first.send("/v1/tools/call", payload("exit"));
      const crashed = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Crashed))(
        exited.text,
      );
      expect(crashed.mcp.upstream).toEqual({ code: -32603, message: "Connection closed" });
      const replacement = yield* report(first);
      expect(replacement.pid).not.toBe(before.pid);
      expect(replacement.calls).toBe(1);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const agent = yield* openAgent({
            mcpUrl: first.server.mcpUrl,
            apiKey: first.key,
            directory: evidence,
            normaliser: makeNormaliser({ t0: undefined }),
          });
          const called = yield* agent.call("execute", {
            code: `return await tools[${JSON.stringify(app.slug)}].ask(${JSON.stringify(payload("ask").input)});`,
          });
          const asked = yield* Schema.decodeUnknownEffect(InputRequired)(called.raw);
          expect(asked.elicitation.message).toBe("Pick a colour");
          const resumed = yield* agent.call("resume", {
            requestId: asked.requestId,
            response: { action: "accept", content: { colour: "teal" } },
          });
          const answered = yield* Schema.decodeUnknownEffect(Resumed)(resumed.raw);
          expect(JSON.stringify(answered.execution)).toContain('"colour":"teal"');
        }),
      );
      // external: the OS can reassign the same ephemeral port on restart.
      const { files } = yield* first.request(Source, source);
      const stale = files.map((file) =>
        file.path === "provider.ts"
          ? {
              ...file,
              content: file.content.replaceAll(new URL(first.server.url).host, "127.0.0.1:9"),
            }
          : file,
      );
      const deployed = yield* first.send("/v1/apps/deploy", {
        owner: "local",
        app: app.id,
        files: stale,
      });
      expect(deployed.status, deployed.text).toBe(200);
      expect(yield* provider(first)).toContain("127.0.0.1:9/");
      yield* first.server.stop;
      const next = yield* start;
      expect(yield* provider(next)).toBe(
        original.replaceAll(new URL(first.server.url).host, new URL(next.server.url).host),
      );
      expect((yield* report(next)).secret).toBe("secret value");
      yield* next.server.up;
      expect((yield* report(next)).plain).toBe("plain value");
    }).pipe(Effect.scoped),
  );
});
