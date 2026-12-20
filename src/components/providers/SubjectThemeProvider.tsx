/**
 * SubjectThemeProvider
 * 
 * Provides subject-specific theming that layers on top of the global theme.
 * Automatically detects the current subject from the route and applies
 * corresponding theme colors via CSS custom properties.
 */

import { createContext, useContext, useEffect, useState, useCallback, useMemo, useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SUBJECT_THEMES, SubjectTheme, hasSubjectTheme } from '@/lib/subjectThemes';

interface ThemeOverride {
  primary?: string;
  accent?: string;
}

interface ThemeOverrides {
  [subjectId: string]: ThemeOverride;
}

interface SubjectThemeContextType {
  currentTheme: SubjectTheme | null;
  isSubjectPage: boolean;
  themeEnabled: boolean;
  toggleTheme: () => void;
  subjectId: string | null;
  overrides: ThemeOverrides;
}

const SubjectThemeContext = createContext<SubjectThemeContextType>({
  currentTheme: null,
  isSubjectPage: false,
  themeEnabled: true,
  toggleTheme: () => {},
  subjectId: null,
  overrides: {},
});

const STORAGE_KEY = 'subject-theme-enabled';
const THEME_OVERRIDES_KEY = 'subject-theme-overrides';

function loadThemeOverrides(): ThemeOverrides {
  try {
    const stored = localStorage.getItem(THEME_OVERRIDES_KEY);
    const value = stored ? JSON.parse(stored) : null;
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

/**
 * Apply theme CSS variables to document root
 */
function applyThemeToDOM(theme: SubjectTheme | null, themeOverrides: ThemeOverrides) {
  const root = document.documentElement;
  
  if (!theme) {
    // Reset to default theme - clear all subject-specific CSS vars
    root.removeAttribute('data-subject-theme');
    root.style.removeProperty('--subject-primary');
    root.style.removeProperty('--subject-accent');
    root.style.removeProperty('--subject-bg');
    root.style.removeProperty('--subject-card');
    root.style.removeProperty('--subject-text');
    root.style.removeProperty('--subject-border');

    return;
  }

  const isDark = root.classList.contains('dark');
  const colors = isDark ? theme.colors.dark : theme.colors.light;
  
  // Get overrides for this subject
  const subjectOverrides = themeOverrides[theme.id] || {};
  const valid = (value?: string) => typeof value === 'string' && /^\d{1,3}(?:\.\d+)? \d{1,3}(?:\.\d+)?% \d{1,3}(?:\.\d+)?%$/.test(value) ? value : undefined;
  
  // Set CSS custom properties with HSL values, applying overrides
  const primary = valid(subjectOverrides.primary) || colors.primary;
  const accent = valid(subjectOverrides.accent) || colors.accent;
  
  root.style.setProperty('--subject-primary', primary);
  root.style.setProperty('--subject-accent', accent);
  root.style.setProperty('--subject-bg', colors.background);
  root.style.setProperty('--subject-card', colors.cardBg);
  root.style.setProperty('--subject-text', colors.text);
  root.style.setProperty('--subject-border', colors.border);
  
  // Add data attribute for CSS targeting
  root.setAttribute('data-subject-theme', theme.id);

}

export function SubjectThemeProvider({ children }: { children: React.ReactNode }) {
  const subjectId = useLocation().pathname.split('/')[1];
  function enabled() {
    try { return localStorage.getItem(STORAGE_KEY) !== 'false'; } catch { return true; }
  }
  const [themeEnabled, setThemeEnabled] = useState(enabled);

  const [overrides, setOverrides] = useState<ThemeOverrides>(() => loadThemeOverrides());

  // Listen for storage changes (when SubjectThemeSettings updates)
  useEffect(() => {
    const handleStorageChange = () => {
      setOverrides(loadThemeOverrides());
      setThemeEnabled(enabled());
    };

    // Listen for custom event from settings
    window.addEventListener('subject-theme-updated', handleStorageChange);
    window.addEventListener('storage', handleStorageChange);
    
    return () => {
      window.removeEventListener('subject-theme-updated', handleStorageChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  // Determine if we're on a valid subject page
  const isSubjectPage = !!subjectId && hasSubjectTheme(subjectId);
  const currentTheme = isSubjectPage && themeEnabled ? SUBJECT_THEMES[subjectId] : null;

  useLayoutEffect(() => {
    applyThemeToDOM(currentTheme, overrides);
    return () => applyThemeToDOM(null, {});
  }, [currentTheme, overrides]);

  // Observe dark mode changes and reapply theme
  useEffect(() => {
    if (!currentTheme) return;

    const root = document.documentElement;
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === 'class') {
          applyThemeToDOM(currentTheme, overrides);
        }
      });
    });
    
    observer.observe(root, { attributes: true });
    
    return () => observer.disconnect();
  }, [currentTheme, overrides]);

  const toggleTheme = useCallback(() => {
    setThemeEnabled(!themeEnabled);
    try { localStorage.setItem(STORAGE_KEY, String(!themeEnabled)); } catch { /* Session only. */ }
  }, [themeEnabled]);

  const value = useMemo(() => ({
    currentTheme, 
    isSubjectPage, 
    themeEnabled, 
    toggleTheme,
    subjectId: subjectId || null,
    overrides,
  }), [currentTheme, isSubjectPage, themeEnabled, toggleTheme, subjectId, overrides]);

  return (
    <SubjectThemeContext.Provider value={value}>
      {children}
    </SubjectThemeContext.Provider>
  );
}

export const useSubjectTheme = () => useContext(SubjectThemeContext);
