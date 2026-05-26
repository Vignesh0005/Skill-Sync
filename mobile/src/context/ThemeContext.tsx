import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';
import { theme } from '../theme';
import { lightColors, darkColors } from '../theme/colors';

type ThemeMode = 'light' | 'dark';

interface ThemeContextType {
  mode: ThemeMode;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const useThemeMode = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useThemeMode must be used within ThemeProvider');
  }
  return ctx;
};

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const [mode, setMode] = useState<ThemeMode>('light');

  useEffect(() => {
    const init = async () => {
      try {
        const stored = await AsyncStorage.getItem('themeMode');
        if (stored === 'light' || stored === 'dark') {
          applyMode(stored);
        } else {
          const system = Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
          applyMode(system);
        }
      } catch {
        applyMode('light');
      }
    };

    init();
  }, []);

  const applyMode = async (next: ThemeMode) => {
    setMode(next);
    theme.colors = next === 'dark' ? darkColors : lightColors;
    try {
      await AsyncStorage.setItem('themeMode', next);
    } catch {
      // ignore storage errors
    }
  };

  const toggleTheme = () => {
    const next: ThemeMode = mode === 'dark' ? 'light' : 'dark';
    applyMode(next);
  };

  return (
    <ThemeContext.Provider value={{ mode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

