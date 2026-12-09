import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  Server,
  WebStandardStreamableHTTPServerTransport,
  type ServerCapabilities,
} from "@modelcontextprotocol/server";
import { proxyServer } from "mcp-proxy";
import { generateMcpSource } from "@executor-js/app-templates";
import { AppId, sourceFilesEqual, StorageError, type Executor } from "@executor-js/sdk/core";
import { Effect, Redacted, Schedule, Schema } from "effect";
import { Hex } from "effect/encoding";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import type { SqlClient } from "effect/sql";
import type { ServerConfig } from "../contracts/config.ts";
import {
  bridgeTokenField,
  LocalStdioMcpApi,
  StdioMcpServerId,
  type StdioMcpServerInput,
} from "../contracts/stdio-mcp.ts";
import { linkAccount } from "./app-accounts.ts";
import { localOwner } from "./owners.ts";

const processIdleMs = 5 * 60_000;
const sessionIdleMs = 10 * 60_000;
const sweepInterval = "30 seconds";
const maxProcessesPerServer = 4;
const startTimeoutMs = 60_000;

const secretHeader = (name: string) => `x-executor-env-${name.toLowerCase()}`;
const bridgeRoute = "/stdio-mcp/:server" as const;
const bridgePath = (server: StdioMcpServerId) => bridgeRoute.replace(":server", server);

const stdioMcpSource = (
  name: string,
  config: ServerConfig,
  server: StdioMcpServerId,
  secrets: ReadonlyArray<string>,
) =>
  generateMcpSource(name, `http://127.0.0.1:${config.port}${bridgePath(server)}`, {
    kind: "methods",
    methods: {
      bridge: {
        kind: "secrets",
        label: "Local process",
        fields: [bridgeTokenField, ...secrets],
        placements: [
          { carrier: "header", name: "authorization", prefix: "Bearer ", field: bridgeTokenField },
          ...secrets.map((name) => ({
            carrier: "header" as const,
            name: secretHeader(name),
            field: name,
          })),
        ],
      },
    },
  }).pipe(Effect.orDie);

const inheritedKeys = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
] as const;

const mergeEnvironment = (
  platform: NodeJS.Platform,
  sources: ReadonlyArray<Readonly<Record<string, string>>>,
  sdkKeys: ReadonlyArray<string>,
): Record<string, string> => {
  if (platform !== "win32") return Object.assign({}, ...sources);
  const sdkSpelling = new Map(sdkKeys.map((key) => [key.toLowerCase(), key] as const));
  const merged = new Map<string, readonly [string, string]>();
  for (const source of sources)
    for (const [key, value] of Object.entries(source)) {
      const identity = key.toLowerCase();
      merged.set(identity, [sdkSpelling.get(identity) ?? key, value]);
    }
  return Object.fromEntries(merged.values());
};

const childEnvironment = (
  env: Readonly<Record<string, string>>,
  secrets: Readonly<Record<string, string>>,
) =>
  mergeEnvironment(
    process.platform,
    [
      Object.fromEntries(
        inheritedKeys.flatMap((key) => {
          const value = process.env[key];
          return value === undefined || value === "" ? [] : [[key, value] as const];
        }),
      ),
      env,
      secrets,
    ],
    Object.keys(getDefaultEnvironment()),
  );

const ServerRow = Schema.Struct({
  id: StdioMcpServerId,
  command: Schema.String,
  args: Schema.Array(Schema.String),
  cwd: Schema.NullOr(Schema.String),
  env: Schema.Record(Schema.String, Schema.String),
  secrets: Schema.Array(Schema.String),
  tokenDigest: Schema.String,
});
type ServerRow = typeof ServerRow.Type;

const storage = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.mapError(() => new StorageError()));

const readServer = (sql: SqlClient.SqlClient, id: StdioMcpServerId) =>
  sql`select id, command, args, cwd, env, secrets, token_digest as "tokenDigest"
    from local_stdio_mcp_servers where id = ${id}`.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(ServerRow))),
    Effect.map((rows) => rows[0]),
    storage,
  );

const sha256 = (crypto: Crypto, value: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).pipe(
    Effect.map((digest) => Hex.encode(new Uint8Array(digest))),
  );
const randomHex = (crypto: Crypto, bytes: number) =>
  Hex.encode(crypto.getRandomValues(new Uint8Array(bytes)));

const JsonRpcRequest = Schema.Struct({
  id: Schema.Union([Schema.String, Schema.Number]),
  method: Schema.String,
});
type RequestId = typeof JsonRpcRequest.Type.id;
const readRequest = (request: Request) =>
  request.method === "POST"
    ? request
        .clone()
        .json()
        .then(Schema.decodeUnknownOption(JsonRpcRequest))
        .catch(() => undefined)
        .then((decoded) => (decoded?._tag === "Some" ? decoded.value : undefined))
    : Promise.resolve(undefined);

const settledBody = (body: ReadableStream<Uint8Array>, settle: () => void) => {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader.read().catch((error: unknown) => {
        settle();
        throw error;
      });
      if (chunk.done) {
        settle();
        controller.close();
      } else controller.enqueue(chunk.value);
    },
    cancel: async (reason) => {
      settle();
      await reader.cancel(reason);
    },
  });
};

interface Upstream {
  readonly server: StdioMcpServerId;
  readonly client: Client;
  readonly forget: () => void;
  sessions: number;
  idleSince: number;
}
interface Session {
  readonly server: StdioMcpServerId;
  readonly upstream: Upstream;
  readonly transport: WebStandardStreamableHTTPServerTransport;
  readonly proxy: Server;
  readonly pending: Set<RequestId>;
  readonly toolCalls: Set<RequestId>;
  lastActive: number;
}
const closeSession = (session: Session) => void session.proxy.close().catch(() => {});

class StdioMcpRefused extends Schema.TaggedError<StdioMcpRefused>()("StdioMcpRefused", {
  status: Schema.Literals([400, 401, 403, 404, 503]),
}) {}
class StdioMcpStartFailed extends Schema.TaggedError<StdioMcpStartFailed>()(
  "StdioMcpStartFailed",
  {},
) {}
class StdioMcpBridgeFailed extends Schema.TaggedError<StdioMcpBridgeFailed>()(
  "StdioMcpBridgeFailed",
  {},
) {}
const bridged = <A>(work: () => Promise<A>) =>
  Effect.tryPromise({ try: work, catch: () => new StdioMcpBridgeFailed() });

export const stdioMcpBridge = (sql: SqlClient.SqlClient, config: ServerConfig, crypto: Crypto) =>
  Effect.gen(function* () {
    const upstreams = new Map<string, Promise<Upstream>>();
    const clients = new Set<Client>();
    const started = new Set<Upstream>();
    const sessions = new Map<string, Session>();
    const retiring = new Set<Session>();
    let closed = false;

    const unregister = (id: string) => {
      const session = sessions.get(id);
      if (session === undefined) return undefined;
      sessions.delete(id);
      session.upstream.sessions -= 1;
      if (session.upstream.sessions === 0) session.upstream.idleSince = Date.now();
      return session;
    };
    const dropSession = (id: string) => {
      const session = unregister(id);
      if (session !== undefined) closeSession(session);
    };
    const closeRetiring = (session: Session) => {
      retiring.delete(session);
      closeSession(session);
    };
    const stop = (upstream: Upstream) => {
      started.delete(upstream);
      upstream.forget();
      void upstream.client.close().catch(() => {});
    };

    const start = async (row: ServerRow, secrets: Record<string, string>, forget: () => void) => {
      const client = new Client(
        { name: "executor-stdio-bridge", version: "1" },
        { capabilities: { elicitation: { form: {} } } },
      );
      clients.add(client);
      const upstream: Upstream = {
        server: row.id,
        client,
        forget,
        sessions: 0,
        idleSince: Date.now(),
      };
      client.setRequestHandler("elicitation/create", async (request) => {
        const asking = [...sessions.values()].flatMap((session) =>
          session.upstream === upstream
            ? [...session.toolCalls].map((id) => ({ session, id }))
            : [],
        );
        return asking.length === 1
          ? asking[0]!.session.proxy.elicitInput(request.params, {
              relatedRequestId: asking[0]!.id,
            })
          : { action: "decline" as const };
      });
      // external: the MCP SDK calls onclose before failing the child's pending requests, so sessions with pending responses close only after those are sent.
      client.onclose = () => {
        clients.delete(client);
        started.delete(upstream);
        forget();
        for (const [id, session] of sessions)
          if (session.upstream === upstream) {
            unregister(id);
            if (session.pending.size === 0) closeSession(session);
            else retiring.add(session);
          }
      };
      await client
        .connect(
          new StdioClientTransport({
            command: row.command,
            args: [...row.args],
            env: childEnvironment(row.env, secrets),
            stderr: "ignore",
            ...(row.cwd === null ? {} : { cwd: row.cwd }),
          }),
          { timeout: startTimeoutMs },
        )
        .catch(async (error: unknown) => {
          await client.close().catch(() => {});
          throw error;
        });
      started.add(upstream);
      return upstream;
    };

    const acquire = (row: ServerRow, secrets: Record<string, string>) =>
      Effect.gen(function* () {
        if (closed) return yield* new StdioMcpRefused({ status: 503 });
        const values = row.secrets.map((name) => secrets[name] ?? "");
        const key = `${row.id}:${yield* sha256(crypto, JSON.stringify(values))}`;
        if (!upstreams.has(key)) {
          const running = [...upstreams.keys()].filter((other) => other.startsWith(`${row.id}:`));
          if (running.length >= maxProcessesPerServer)
            return yield* new StdioMcpRefused({ status: 503 });
          const forget = () => {
            if (upstreams.get(key) === starting) upstreams.delete(key);
          };
          const starting = start(row, secrets, forget);
          upstreams.set(key, starting);
          starting.catch(forget);
        }
        return yield* Effect.tryPromise({
          try: () => upstreams.get(key)!,
          catch: () => new StdioMcpStartFailed(),
        });
      });

    const openSession = async (upstream: Upstream) => {
      const capabilities: ServerCapabilities = upstream.client.getServerCapabilities() ?? {};
      const version = upstream.client.getServerVersion() ?? {
        name: "stdio-mcp-server",
        version: "0",
      };
      const instructions = upstream.client.getInstructions();
      const proxy = new Server(
        { name: version.name, version: version.version },
        { capabilities, ...(instructions === undefined ? {} : { instructions }) },
      );
      await proxyServer({
        client: upstream.client,
        server: proxy,
        serverCapabilities: capabilities,
      });
      const transport: WebStandardStreamableHTTPServerTransport =
        new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (id) => {
            upstream.sessions += 1;
            sessions.set(id, {
              server: upstream.server,
              upstream,
              transport,
              proxy,
              pending: new Set(),
              toolCalls: new Set(),
              lastActive: Date.now(),
            });
          },
          onsessionclosed: dropSession,
        });
      await proxy.connect(transport);
      return { proxy, transport };
    };

    const tracked = async (session: Session, request: Request) => {
      const message = await readRequest(request);
      if (message === undefined) return session.transport.handleRequest(request);
      session.pending.add(message.id);
      if (message.method === "tools/call") session.toolCalls.add(message.id);
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        session.pending.delete(message.id);
        session.toolCalls.delete(message.id);
        if (retiring.has(session) && session.pending.size === 0) closeRetiring(session);
      };
      const response = await session.transport.handleRequest(request).catch((error: unknown) => {
        settle();
        throw error;
      });
      if (response.body === null) {
        settle();
        return response;
      }
      return new Response(settledBody(response.body, settle), response);
    };

    const dispatch = (row: ServerRow, request: Request) =>
      Effect.gen(function* () {
        const id = request.headers.get("mcp-session-id");
        if (id !== null) {
          const session = sessions.get(id);
          if (session === undefined || session.server !== row.id)
            return yield* new StdioMcpRefused({ status: 404 });
          session.lastActive = Date.now();
          return yield* bridged(() => tracked(session, request));
        }
        if ((yield* Effect.promise(() => readRequest(request)))?.method !== "initialize")
          return yield* new StdioMcpRefused({ status: 400 });
        const secrets: Record<string, string> = {};
        for (const name of row.secrets) {
          const value = request.headers.get(secretHeader(name));
          if (value === null || value === "") return yield* new StdioMcpRefused({ status: 401 });
          secrets[name] = value;
        }
        const upstream = yield* acquire(row, secrets);
        return yield* bridged(async () => {
          const { proxy, transport } = await openSession(upstream);
          return transport.handleRequest(request).finally(async () => {
            if (transport.sessionId === undefined) await proxy.close().catch(() => {});
          });
        });
      });

    const hosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
    const http = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (request.headers.origin !== undefined || !hosts.has(request.headers.host ?? ""))
        return yield* new StdioMcpRefused({ status: 403 });
      const { server } = yield* HttpRouter.schemaPathParams(
        Schema.Struct({ server: StdioMcpServerId }),
      ).pipe(Effect.mapError(() => new StdioMcpRefused({ status: 404 })));
      const row = yield* readServer(sql, server);
      const token = /^Bearer (.+)$/u.exec(request.headers.authorization ?? "")?.[1];
      if (
        row === undefined ||
        token === undefined ||
        (yield* sha256(crypto, token)) !== row.tokenDigest
      )
        return yield* new StdioMcpRefused({ status: 401 });
      const web = yield* HttpServerRequest.toWeb(request);
      return HttpServerResponse.fromWeb(yield* dispatch(row, web));
    }).pipe(
      Effect.catchTags({
        StdioMcpRefused: (refused) =>
          Effect.succeed(HttpServerResponse.empty({ status: refused.status })),
        StdioMcpStartFailed: () =>
          Effect.logWarning("Stdio MCP server did not start").pipe(
            Effect.as(HttpServerResponse.empty({ status: 502 })),
          ),
        StdioMcpBridgeFailed: () =>
          Effect.logWarning("Stdio MCP bridge request failed").pipe(
            Effect.as(HttpServerResponse.empty({ status: 502 })),
          ),
        StorageError: () => Effect.succeed(HttpServerResponse.empty({ status: 503 })),
      }),
    );

    const sweep = Effect.sync(() => {
      const now = Date.now();
      for (const [id, session] of sessions)
        if (now - session.lastActive > sessionIdleMs) dropSession(id);
      for (const session of retiring)
        if (now - session.lastActive > sessionIdleMs) closeRetiring(session);
      for (const upstream of started)
        if (upstream.sessions === 0 && now - upstream.idleSince > processIdleMs) stop(upstream);
    });
    yield* Effect.forkScoped(sweep.pipe(Effect.repeat(Schedule.spaced(sweepInterval))));
    yield* Effect.addFinalizer(() =>
      Effect.promise(() => {
        closed = true;
        return Promise.allSettled([...clients].map((client) => client.close()));
      }),
    );
    return { route: bridgeRoute, http };
  });

const cleanup = <A, E, R>(what: string, effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.asVoid,
    Effect.catchCause((cause) => Effect.logError(`Stdio MCP server ${what} failed`, cause)),
  );

export const stdioMcpHandlers = (
  executor: Executor,
  sql: SqlClient.SqlClient,
  config: ServerConfig,
  crypto: Crypto,
) => {
  const create = (input: StdioMcpServerInput) =>
    Effect.gen(function* () {
      const id = StdioMcpServerId.make(`stdio_${randomHex(crypto, 16)}`);
      const token = randomHex(crypto, 32);
      const secrets = Object.entries(input.secrets ?? {});
      const generated = yield* stdioMcpSource(
        input.name,
        config,
        id,
        secrets.map(([name]) => name),
      );
      const { app } = yield* executor.apps.deploy({
        owner: localOwner,
        name: input.name,
        files: generated.files,
      });
      const provision = Effect.gen(function* () {
        yield* sql`insert into local_stdio_mcp_servers
            (id, app, command, args, cwd, env, secrets, token_digest)
          values (${id}, ${app.id}, ${input.command}, ${JSON.stringify(input.args ?? [])}::jsonb,
            ${input.cwd ?? null}, ${JSON.stringify(input.env ?? {})}::jsonb,
            ${JSON.stringify(secrets.map(([name]) => name))}::jsonb,
            ${yield* sha256(crypto, token)})`.pipe(storage);
        const requirement = app.requirements.accounts.service;
        if (requirement === undefined) return yield* Effect.die("The generated app has no account");
        const account = yield* executor.managedAccounts.add({
          owner: localOwner,
          provider: requirement.provider,
          method: "bridge",
          label: input.name,
          fields: Redacted.make({
            [bridgeTokenField]: token,
            ...Object.fromEntries(secrets.map(([name, value]) => [name, Redacted.value(value)])),
          }),
        });
        yield* linkAccount(sql, executor, {
          app: app.id,
          scope: "user",
          requirement: "service",
          account: account.id,
        }).pipe(
          Effect.catchTag("RequirementMismatch", (mismatch) => Effect.die(mismatch)),
          Effect.onError(() =>
            cleanup(
              "account removal",
              executor.accounts.remove({ owner: localOwner, account: account.id }),
            ),
          ),
        );
        return { app, account: account.id };
      });
      return yield* provision.pipe(
        Effect.onError(() =>
          cleanup("app removal", executor.apps.remove({ owner: localOwner, app: app.id })),
        ),
      );
    });
  return HttpApiBuilder.group(LocalStdioMcpApi, "stdioMcpServers", (handlers) =>
    Effect.succeed(handlers.handle("create", ({ payload }) => create(payload))),
  );
};

const StoredApp = Schema.Struct({
  id: StdioMcpServerId,
  app: AppId,
  secrets: Schema.Array(Schema.String),
});

export const refreshStdioMcpApps = (
  executor: Executor,
  sql: SqlClient.SqlClient,
  config: ServerConfig,
) =>
  Effect.gen(function* () {
    const rows = yield* sql`select id, app, secrets from local_stdio_mcp_servers`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(StoredApp))),
      storage,
    );
    yield* Effect.forEach(
      rows,
      (row) =>
        cleanup(
          "refresh",
          Effect.gen(function* () {
            const deployed = yield* executor.apps.get({ owner: localOwner, app: row.app });
            const name = deployed.requirements.accounts.service?.definition.name;
            if (name === undefined) return;
            const { files } = yield* stdioMcpSource(name, config, row.id, row.secrets);
            const current = yield* executor.apps.source({ owner: localOwner, app: row.app });
            if (sourceFilesEqual(current.files, files)) return;
            yield* executor.apps.deploy({ owner: localOwner, app: row.app, files });
          }),
        ),
      { discard: true },
    );
  }).pipe(
    Effect.catchCause((cause) => Effect.logError("Stdio MCP apps were not refreshed", cause)),
  );
