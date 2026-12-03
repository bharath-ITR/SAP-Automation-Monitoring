import { createSlice } from '@reduxjs/toolkit';

interface ThemeState {
  dark: boolean;
}

const saved = localStorage.getItem('sap_monitor_theme_v2');
const isDark = saved ? saved === 'dark' : false;

if (isDark) document.documentElement.classList.add('dark');
else document.documentElement.classList.remove('dark');

const themeSlice = createSlice({
  name: 'theme',
  initialState: { dark: isDark } as ThemeState,
  reducers: {
    toggleTheme(state) {
      state.dark = !state.dark;
      localStorage.setItem('sap_monitor_theme_v2', state.dark ? 'dark' : 'light');
      if (state.dark) document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
    },
  },
});

export const { toggleTheme } = themeSlice.actions;
export default themeSlice.reducer;
