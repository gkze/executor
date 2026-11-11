import { Schema } from "effect";

export const Theme = Schema.Literals(["system", "light", "dark"]);
export type Theme = typeof Theme.Type;
export const isTheme = Schema.is(Theme);

const overrides = Theme.literals.filter((theme) => theme !== "system");

export const themeCookie = "executor-theme";

export const parseTheme = (value: string | undefined): Theme =>
  value !== undefined && isTheme(value) ? value : "system";

export const applySavedThemeScript = `(() => {
  const saved = document.cookie.split("; ").find((part) => part.startsWith("${themeCookie}="));
  const theme = saved && saved.slice(${themeCookie.length + 1});
  if (!${JSON.stringify(overrides)}.includes(theme)) return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = theme;
})();`;
