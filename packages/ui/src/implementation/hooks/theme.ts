import { useCallback, useSyncExternalStore } from "react";
import { parseTheme, themeCookie, type Theme } from "../../contracts/theme.ts";

const readTheme = (): Theme => parseTheme(document.documentElement.dataset.theme);

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

export function useTheme(): readonly [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as const);
  const setTheme = useCallback((next: Theme) => {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      next === "system"
        ? `${themeCookie}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
        : `${themeCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    const instant = document.createElement("style");
    instant.textContent = "*, *::before, *::after { transition: none !important; }";
    document.head.append(instant);
    const root = document.documentElement;
    if (next === "system") delete root.dataset.theme;
    else root.dataset.theme = next;
    document
      .querySelector('meta[name="color-scheme"]')
      ?.setAttribute("content", next === "system" ? "light dark" : next);
    getComputedStyle(root).getPropertyValue("color");
    requestAnimationFrame(() => instant.remove());
  }, []);
  return [theme, setTheme];
}

export const darkThemeMedia = (theme: Theme) =>
  theme === "dark" ? "all" : theme === "light" ? "not all" : "(prefers-color-scheme: dark)";
