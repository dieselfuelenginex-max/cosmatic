import { createContext, useContext, useEffect, useState } from 'react';
import { IconMoon, IconSun } from '../components/icons.jsx';
import { LangToggle, useI18n } from './i18n.jsx';

/**
 * Dark theme: data-theme="dark" on <html> flips the CSS variables in
 * index.css. Choice persists in localStorage cosmatic-theme; first
 * visit follows prefers-color-scheme. The inline script in
 * index.html applies it before first paint (no flash).
 */
const ThemeContext = createContext({ theme: 'light', setTheme: () => {}, toggleTheme: () => {} });

export function initialTheme() {
  try {
    const saved = localStorage.getItem('cosmatic-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* ignore */ }
  try {
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch { /* ignore */ }
  return 'light';
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const setTheme = (next) => {
    setThemeState(next);
    try { localStorage.setItem('cosmatic-theme', next); } catch { /* ignore */ }
  };
  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');
  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

/** Icon toggle button (44px hit area) for header/sidebar/storefront. */
export function ThemeToggle({ className = '' }) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-pressed={dark}
      aria-label={t(dark ? 'အလင်း theme' : 'အမှောင် theme')}
      title={t(dark ? 'အလင်း theme' : 'အမှောင် theme')}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink transition-colors hover:bg-background ${className}`}
    >
      {dark ? <IconSun className="h-[18px] w-[18px]" /> : <IconMoon className="h-[18px] w-[18px]" />}
    </button>
  );
}

/**
 * Language + theme as one aligned header group: both controls are
 * exactly 44px tall, rounded-full, 8px apart, vertically centered.
 * `corner` pins the group to the top-right corner of the viewport
 * (auth / invite / not-found pages with no header bar).
 */
export function HeaderControls({ className = '', corner = false }) {
  const cornerCls = corner
    ? 'fixed right-4 top-4 z-30 sm:right-5 sm:top-5'
    : '';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 ${cornerCls} ${className}`}>
      <LangToggle />
      <ThemeToggle />
    </span>
  );
}
