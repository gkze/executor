import {
  AccountFieldsInvalid,
  AccountId,
  AccountNotFound,
  AccountSelectionInvalid,
  AppHostUnavailable,
  AppName,
  AppNameTaken,
  AppNotFound,
  AppSlugTaken,
  AppVersionChanged,
  AuthMethodInvalid,
  BuildMemoryExceeded,
  CredentialsError,
  DeployLimitReached,
  DeployedApp,
  MarkdownUnavailable,
  ProviderNotFound,
  RequestRejection,
  SkillDefinitionInvalid,
  StorageError,
  VersionBuildFailed,
  sourceErrors,
} from "@executor-js/sdk";
import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api";

export const StdioMcpServerId = Schema.String.check(Schema.isPattern(/^stdio_[0-9a-f]{32}$/u)).pipe(
  Schema.brand("StdioMcpServerId"),
);
export type StdioMcpServerId = typeof StdioMcpServerId.Type;

export const EnvName = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u));

export const bridgeTokenField = "token";

const SecretValue = Schema.String.check(
  Schema.isPattern(/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/u),
);

const AbsolutePath = Schema.String.check(
  Schema.makeFilter((value) => /^(\/|[A-Za-z]:[\\/]|\\\\)/u.test(value), {
    expected: "an absolute path",
  }),
);

const distinctNames = (input: {
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly secrets?: Readonly<Record<string, unknown>> | undefined;
}) => {
  const secrets = Object.keys(input.secrets ?? {}).map((name) => name.toLowerCase());
  const plain = new Set(Object.keys(input.env ?? {}).map((name) => name.toLowerCase()));
  return (
    new Set(secrets).size === secrets.length &&
    !secrets.some((name) => plain.has(name)) &&
    !Object.hasOwn(input.secrets ?? {}, bridgeTokenField)
  );
};

export const StdioMcpServerInput = Schema.Struct({
  name: AppName,
  command: Schema.NonEmptyString,
  args: Schema.optional(Schema.Array(Schema.String)),
  cwd: Schema.optional(AbsolutePath),
  env: Schema.optional(Schema.Record(EnvName, Schema.String)),
  secrets: Schema.optional(Schema.Record(EnvName, Schema.RedactedFromValue(SecretValue))),
}).check(
  Schema.makeFilter(distinctNames, {
    expected: `secret names distinct from each other and from plain variable names ignoring case, and none named "${bridgeTokenField}"`,
  }),
);
export type StdioMcpServerInput = typeof StdioMcpServerInput.Type;

export const StdioMcpServerCreated = Schema.Struct({ app: DeployedApp, account: AccountId });

const localStdioMcpApi = HttpApi.make("local-stdio-mcp").add(
  HttpApiGroup.make("stdioMcpServers").add(
    HttpApiEndpoint.post("create", "/v1/stdio-mcp-servers", {
      payload: StdioMcpServerInput,
      success: StdioMcpServerCreated,
      error: [
        StorageError,
        ...sourceErrors,
        VersionBuildFailed,
        BuildMemoryExceeded,
        AppHostUnavailable,
        DeployLimitReached,
        MarkdownUnavailable,
        SkillDefinitionInvalid,
        AppNameTaken,
        AppSlugTaken,
        AppNotFound,
        AppVersionChanged,
        AccountNotFound,
        AccountSelectionInvalid,
        CredentialsError,
        ProviderNotFound,
        AuthMethodInvalid,
        AccountFieldsInvalid,
      ],
    })
      .annotate(OpenApi.Summary, "Add a stdio MCP server")
      .annotate(
        OpenApi.Description,
        "Create and deploy an app for a stdio MCP server that this local server starts and serves over HTTP. The command runs on this machine as the user running Executor, without a shell. Secret variables are saved only in the account linked to the app.",
      ),
  ),
);
export const LocalStdioMcpApi = localStdioMcpApi.middleware(RequestRejection);
