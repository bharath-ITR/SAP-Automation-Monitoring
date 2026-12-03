/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fff4ef',
          100: '#ffe5d9',
          200: '#ffc7b0',
          300: '#ffa07a',
          400: '#ff7443',
          500: '#f05a28',
          600: '#dc4516',
          700: '#b73511',
        },
        surface: {
          light: '#f7f7f6',
          cardLight: '#ffffff',
          dark: '#0e0e10',
          cardDark: '#161618',
          borderDark: '#26262a',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
