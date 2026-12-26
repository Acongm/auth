"use client";

import { PlatformThemeSwitch } from "@acongm-peng/platform-header";
import { useEffect, useState } from "react";
import {
  applyTheme,
  readTheme,
  setTheme,
  watchSystemTheme,
  type AcongmTheme,
} from "@acongm-peng/platform-header/theme";

export const ThemeToggle = () => {
  const [theme, setCurrentTheme] = useState<AcongmTheme>("system");

  useEffect(() => {
    const sync = () => {
      const current = readTheme();
      setCurrentTheme(current);
      applyTheme(current);
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);

  useEffect(
    () => watchSystemTheme(theme, () => setCurrentTheme(readTheme())),
    [theme],
  );

  return (
    <PlatformThemeSwitch
      value={theme}
      onValueChange={(nextTheme) => {
        setTheme(nextTheme);
        setCurrentTheme(nextTheme);
      }}
    />
  );
};
