export type Theme = "light" | "dark";

const storageKey = "worldnews:theme";
const themeColors: Record<Theme, string> = { light: "#f6f4ef", dark: "#0e1116" };

const storedTheme = (): Theme | null => {
  try {
    const value = localStorage.getItem(storageKey);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
};

const systemTheme = (): Theme => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? systemTheme();

const applyTheme = (theme: Theme) => {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColors[theme]);
};

export const initTheme = () => {
  applyTheme(storedTheme() ?? systemTheme());

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (!storedTheme()) applyTheme(systemTheme());
  });
};

export const toggleTheme = () => {
  const next: Theme = currentTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    // Private mode: the choice just will not persist.
  }
};
