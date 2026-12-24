"use client";

import { useEffect, useState } from "react";
import { THEME_STORAGE_KEY } from "../lib/theme";

export function ThemeToggle() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset.theme === "light"), []);

  const toggle = () => {
    const next = !light;
    if (next) document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    // Private browsing can refuse storage; the theme still applies to this page.
    try { localStorage.setItem(THEME_STORAGE_KEY, next ? "light" : "dark"); } catch { /* not persisted */ }
    setLight(next);
  };

  return (
    <button type="button" className="k-theme-toggle" onClick={toggle} aria-label={light ? "Use dark theme" : "Use light theme"}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        {light ? <path d="M13 9.6A5.5 5.5 0 1 1 6.4 3 4.4 4.4 0 0 0 13 9.6Z" /> : <><circle cx="8" cy="8" r="2.8" /><path d="M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M3.2 12.8l1.1-1.1M11.7 4.3l1.1-1.1" /></>}
      </svg>
    </button>
  );
}
