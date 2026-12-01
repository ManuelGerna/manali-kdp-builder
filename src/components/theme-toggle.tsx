"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";

const themes: { value: Theme; label: string }[] = [
  { value: "light", label: "Chiaro" },
  { value: "dark", label: "Scuro" },
  { value: "system", label: "Sistema" },
];

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("kdp-builder-theme", theme);
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    const saved = localStorage.getItem("kdp-builder-theme");
    if (saved === "light" || saved === "dark" || saved === "system") {
      setTheme(saved);
      applyTheme(saved);
      return;
    }

    applyTheme("system");
  }, []);

  if (compact) {
    return (
      <select
        aria-label="Tema interfaccia"
        className="theme-select"
        onChange={(event) => {
          const next = event.target.value as Theme;
          setTheme(next);
          applyTheme(next);
        }}
        value={theme}
      >
        {themes.map((option) => (
          <option key={option.value} value={option.value}>
            Tema: {option.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div aria-label="Tema interfaccia" className="theme-toggle" role="group">
      {themes.map((option) => (
        <button
          aria-pressed={theme === option.value}
          className={theme === option.value ? "is-active" : ""}
          key={option.value}
          onClick={() => {
            setTheme(option.value);
            applyTheme(option.value);
          }}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
