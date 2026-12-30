import { expect, layer } from "@effect/vitest";
import { fixedAnswer, freePort, startFixedServer } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { LocalLive, localServer } from "../support/local.ts";
import { scenarios } from "../test-plan.ts";

const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Release = Schema.Struct({ version: Schema.String });
const files = (apps: string, content: string, dependencies: Record<string, string> = {}) => [
  { path: "index.ts", content },
  {
    path: "package.json",
    content: JSON.stringify({
      name: "fixture",
      type: "module",
      private: true,
      dependencies: { apps, ...dependencies },
    }),
  },
];

layer(LocalLive, { excludeTestServices: true })("Local providers", (it) => {
  it.effect(scenarios.oauth, () =>
    Effect.gen(function* () {
      const { start } = yield* localServer;
      const { request, server } = yield* start;
      const { version } = yield* request(Release, "/api/framework/release");
      for (const [label, secret, status] of [
        ["empty", "", 200],
        ["null", null, 201],
      ] as const) {
        const issuer = yield* startFixedServer({});
        const url = issuer.url;
        yield* issuer.answer(
          "/mcp",
          fixedAnswer(
            401,
            {},
            {
              "www-authenticate": `Bearer resource_metadata="${url}/.well-known/oauth-protected-resource/mcp"`,
            },
          ),
        );
        yield* issuer.answer("/.well-known/oauth-protected-resource/mcp", {
          resource: url + "/mcp",
          authorization_servers: [url],
        });
        yield* issuer.answer("/.well-known/oauth-authorization-server", {
          issuer: url,
          authorization_endpoint: url + "/authorize",
          token_endpoint: url + "/token",
          registration_endpoint: url + "/register",
          token_endpoint_auth_methods_supported: ["none"],
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
        });
        yield* issuer.answer(
          "/register",
          fixedAnswer(status, {
            client_id: label,
            client_secret: secret,
            token_endpoint_auth_method: "none",
          }),
        );
        const name = "OAuth " + label;
        const { app } = yield* request(Deployed, "/v1/apps/deploy", {
          owner: "local",
          name,
          files: files(
            version,
            `
import { defineApp, defineProvider, oauth2, router } from "apps";
const service = defineProvider({
  name: ${JSON.stringify(name)},
  hosts: [${JSON.stringify(new URL(url).host)}],
  auth: { oauth: oauth2({ discover: "${url}/mcp" }) },
});
export default defineApp({ user: { accounts: { service } } }, async () => ({ tools: router({}) }));`,
          ),
        });
        const { connection } = yield* request(
          Schema.Struct({ connection: Schema.String }),
          `/account-connect/api/apps/${app.id}/accounts/user/service/connections`,
          {},
        );
        const result = yield* request(
          Schema.Struct({ authorizationUrl: Schema.String }),
          "/v1/account-connections/oauth/start",
          { connection, method: "oauth", redirectUri: server.url + "/api/oauth/callback" },
        );
        expect(new URL(result.authorizationUrl).searchParams.get("client_id")).toBe(label);
      }
    }).pipe(Effect.scoped),
  );
  it.effect(scenarios.graphql, () =>
    Effect.gen(function* () {
      const { start } = yield* localServer;
      const { request, send } = yield* start;
      const { version } = yield* request(Release, "/api/framework/release");
      const upstream = yield* startFixedServer({
        "/graphql": {
          errors: null,
          data: {
            __schema: {
              queryType: { name: "Query" },
              mutationType: null,
              types: [
                {
                  kind: "OBJECT",
                  name: "Query",
                  inputFields: null,
                  enumValues: null,
                  fields: [
                    {
                      name: "hello",
                      args: [],
                      description: "Say hello",
                      type: { kind: "SCALAR", name: "String" },
                    },
                  ],
                },
              ],
            },
          },
        },
      });
      const list = (name: string, url: string) =>
        Effect.gen(function* () {
          const { app } = yield* request(Deployed, "/v1/apps/deploy", {
            owner: "local",
            name,
            files: files(
              version,
              `
import { defineApp } from "apps";
import { graphqlRouter } from "apps/graphql";
export default defineApp({}, async ({ signal }) => ({
  tools: await graphqlRouter({ url: ${JSON.stringify(url)}, signal }),
}));`,
              { graphql: "16.11.0" },
            ),
          });
          return yield* send("/v1/tools?app=" + app.id);
        });
      const listed = yield* list("Null errors", upstream.url + "/graphql");
      expect(listed.status, listed.text).toBe(200);
      expect(listed.text).toContain("query_hello");
      const failed = yield* list("Disconnected", `http://127.0.0.1:${yield* freePort}/graphql`);
      expect(failed.status, failed.text).toBe(502);
      expect(failed.text).toContain("the connection failed");
    }).pipe(Effect.scoped),
  );
});
