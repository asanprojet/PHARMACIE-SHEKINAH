import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'dark' | 'light' | 'emerald' | 'ocean' | 'high_contrast';
export type MenuLayout = 'horizontal' | 'vertical';

export interface ThemeDefinition {
  id: ThemeMode;
  name: string;
  shortName: string;
  description: string;
  isLight: boolean;
  metaThemeColor: string;
  preview: {
    canvas: string;
    card: string;
    accent: string;
    textPrimary: string;
    textMuted: string;
    border: string;
  };
  chart: {
    grid: string;
    axis: string;
    tooltipBg: string;
    tooltipBorder: string;
    tooltipText: string;
  };
}

export const THEME_OPTIONS: ThemeDefinition[] = [
  {
    id: 'dark',
    name: 'Sombre Clinique',
    shortName: 'Sombre',
    description: 'Fond bleu nuit clinique et texte blanc haute lisibilité.',
    isLight: false,
    metaThemeColor: '#070b14',
    preview: {
      canvas: '#070b14',
      card: '#0c1222',
      accent: '#2563eb',
      textPrimary: '#f8fafc',
      textMuted: '#94a3b8',
      border: '#1e293b',
    },
    chart: {
      grid: '#1e293b',
      axis: '#94a3b8',
      tooltipBg: '#090d18',
      tooltipBorder: '#334155',
      tooltipText: '#f8fafc',
    },
  },
  {
    id: 'light',
    name: 'Clair Officine',
    shortName: 'Clair',
    description: 'Fond blanc lumineux avec texte noir/ardoise foncé pour plein jour.',
    isLight: true,
    metaThemeColor: '#f1f5f9',
    preview: {
      canvas: '#f1f5f9',
      card: '#ffffff',
      accent: '#2563eb',
      textPrimary: '#0f172a',
      textMuted: '#475569',
      border: '#cbd5e1',
    },
    chart: {
      grid: '#e2e8f0',
      axis: '#475569',
      tooltipBg: '#ffffff',
      tooltipBorder: '#cbd5e1',
      tooltipText: '#0f172a',
    },
  },
  {
    id: 'emerald',
    name: 'Vert Pharmacie',
    shortName: 'Vert Pharma',
    description: 'Ambiance officine apaisante vert émeraude et texte menthe clair.',
    isLight: false,
    metaThemeColor: '#041510',
    preview: {
      canvas: '#041510',
      card: '#08241c',
      accent: '#10b981',
      textPrimary: '#ecfdf5',
      textMuted: '#86efac',
      border: '#134e3a',
    },
    chart: {
      grid: '#134e3a',
      axis: '#6ee7b7',
      tooltipBg: '#061c15',
      tooltipBorder: '#1a634b',
      tooltipText: '#ecfdf5',
    },
  },
  {
    id: 'ocean',
    name: 'Bleu Médical',
    shortName: 'Bleu Médical',
    description: 'Bleu hospitalier profond avec texte blanc glacier confortable.',
    isLight: false,
    metaThemeColor: '#051226',
    preview: {
      canvas: '#051226',
      card: '#0a2040',
      accent: '#0ea5e9',
      textPrimary: '#f0f9ff',
      textMuted: '#93c5fd',
      border: '#1d4278',
    },
    chart: {
      grid: '#1d4278',
      axis: '#93c5fd',
      tooltipBg: '#071832',
      tooltipBorder: '#285496',
      tooltipText: '#f0f9ff',
    },
  },
  {
    id: 'high_contrast',
    name: 'Contraste Élevé',
    shortName: 'Contraste +',
    description: 'Fond noir absolu et texte blanc pur pour lisibilité maximale.',
    isLight: false,
    metaThemeColor: '#000000',
    preview: {
      canvas: '#000000',
      card: '#0a0a0f',
      accent: '#3b82f6',
      textPrimary: '#ffffff',
      textMuted: '#e4e4e7',
      border: '#52525b',
    },
    chart: {
      grid: '#27272a',
      axis: '#e4e4e7',
      tooltipBg: '#09090b',
      tooltipBorder: '#52525b',
      tooltipText: '#ffffff',
    },
  },
];

const STORAGE_KEY = 'shekinah_theme_mode';
const MENU_LAYOUT_STORAGE_KEY = 'shekinah_menu_layout';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  cycleLightDark: () => void;
  themeMeta: ThemeDefinition;
  isLight: boolean;
  menuLayout: MenuLayout;
  setMenuLayout: (layout: MenuLayout) => void;
  toggleMenuLayout: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const resolveInitialTheme = (): ThemeMode => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeMode | null;
    if (saved && THEME_OPTIONS.some((t) => t.id === saved)) {
      return saved;
    }
    const erpRaw = localStorage.getItem('pharmaflow_erp_settings');
    if (erpRaw) {
      const parsed = JSON.parse(erpRaw);
      const fromErp = parsed?.appearance?.themeMode as ThemeMode | undefined;
      if (fromErp && THEME_OPTIONS.some((t) => t.id === fromErp)) {
        return fromErp;
      }
    }
  } catch {
    // ignore storage access issues
  }
  return 'dark';
};

const resolveInitialMenuLayout = (): MenuLayout => {
  try {
    const saved = localStorage.getItem(MENU_LAYOUT_STORAGE_KEY) as MenuLayout | null;
    if (saved === 'horizontal' || saved === 'vertical') {
      return saved;
    }
    const erpRaw = localStorage.getItem('pharmaflow_erp_settings');
    if (erpRaw) {
      const parsed = JSON.parse(erpRaw);
      const fromErp = parsed?.appearance?.menuLayout as MenuLayout | undefined;
      if (fromErp === 'horizontal' || fromErp === 'vertical') {
        return fromErp;
      }
    }
  } catch {
    // ignore storage access issues
  }
  return 'horizontal';
};

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(resolveInitialTheme);
  const [menuLayout, setMenuLayoutState] = useState<MenuLayout>(resolveInitialMenuLayout);

  const themeMeta = useMemo(
    () => THEME_OPTIONS.find((t) => t.id === theme) || THEME_OPTIONS[0],
    [theme]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (themeMeta.isLight) {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }

    const metaTag = document.querySelector('meta[name="theme-color"]');
    if (metaTag) {
      metaTag.setAttribute('content', themeMeta.metaThemeColor);
    }

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme, themeMeta]);

  useEffect(() => {
    try {
      localStorage.setItem(MENU_LAYOUT_STORAGE_KEY, menuLayout);
    } catch {
      // ignore storage errors
    }
  }, [menuLayout]);

  const setTheme = (mode: ThemeMode) => {
    setThemeState(mode);
  };

  const cycleLightDark = () => {
    setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const setMenuLayout = (layout: MenuLayout) => {
    setMenuLayoutState(layout);
  };

  const toggleMenuLayout = () => {
    setMenuLayoutState((prev) => (prev === 'horizontal' ? 'vertical' : 'horizontal'));
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        cycleLightDark,
        themeMeta,
        isLight: themeMeta.isLight,
        menuLayout,
        setMenuLayout,
        toggleMenuLayout,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
};
