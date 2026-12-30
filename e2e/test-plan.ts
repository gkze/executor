export const scenarios = {
  oauth: "Public OAuth registration accepts empty and null secrets",
  graphql: "GraphQL discovery accepts null errors and reports an unreachable server",
  stdio: "Local stdio MCP keeps its account and tools when the server changes ports",
  managed: "Local Executor protects the built-in app from code changes",
};
