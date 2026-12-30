import * as NodeServices from "@effect/platform-node/NodeServices";
import { startLocal } from "@executor-js/lab";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { expect } from "@effect/vitest";

export const LocalLive = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

export const localServer = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const client = yield* HttpClient.HttpClient;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "fork-e2e-" });
  const evidence = path.resolve(".local/e2e", path.basename(directory));
  const start = Effect.gen(function* () {
    const server = yield* startLocal({
      checkout: process.cwd(),
      dataDirectory: path.join(directory, "data"),
      logFile: path.join(evidence, "server.log"),
    });
    const key = yield* server.apiKey;
    const send = (target: string, body?: unknown, headers: Record<string, string> = {}) =>
      Effect.gen(function* () {
        const url = server.url + target;
        const response = yield* client.execute(
          (body === undefined
            ? HttpClientRequest.get(url)
            : HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(body))
          ).pipe(HttpClientRequest.bearerToken(key), HttpClientRequest.setHeaders(headers)),
        );
        const text = yield* response.text;
        return { status: response.status, text };
      });
    const request = <A, I>(schema: Schema.Codec<A, I>, target: string, body?: unknown) =>
      Effect.gen(function* () {
        const response = yield* send(target, body);
        expect(response.status, response.text).toBe(200);
        return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(response.text);
      });
    return { server, key, request, send };
  });
  return { start, directory, evidence };
});
