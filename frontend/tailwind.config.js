/** Palette: abyss navy surfaces, signal blue actions, cyan for live/healthy data. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        abyss: { 950: '#050d1a', 900: '#081528', 800: '#0c1d36', 700: '#112848', 600: '#1a3560', 500: '#27487d' },
        signal: { 400: '#5b9dff', 500: '#2f7bff', 600: '#1f62dd' },
        tide: { 300: '#7ae8f7', 400: '#34d6ee', 500: '#13bcd6' },
        ink: { 100: '#e8eefb', 200: '#c3cee6', 300: '#93a3c4', 400: '#6b7ca3' },
      },
      fontFamily: { sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'], mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'] },
    },
  },
  plugins: [],
};
