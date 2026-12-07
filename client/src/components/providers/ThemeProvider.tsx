import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';

/**
 * Wraps the app in next-themes so theme-aware components can adapt.
 * For now the app is dark everywhere — `forcedTheme` overrides
 * localStorage and OS preference entirely. When we ship a theme toggle,
 * drop `forcedTheme` and switch to `defaultTheme` / `enableSystem`.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      forcedTheme="dark"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
