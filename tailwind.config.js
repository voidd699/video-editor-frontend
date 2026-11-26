export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        void: '#08090a',
        carbon: '#0f1011',
        obsidian: '#161718',
        graphite: '#23252a',
        smoke: '#383b3f',
        ash: '#62666d',
        fog: '#8a8f98',
        mist: '#d0d6e0',
        bone: '#e5e5e6',
        paper: '#ffffff',
        'acid-lime': '#e4f222',
        'pulse-green': '#27a644',
        'coral-red': '#eb5757',
        'signal-teal': '#02b8cc',
        'iris-violet': '#6366f1',
        lavender: '#8b5cf6',
        dark: {
          900: '#08090a',
          800: '#0f1011',
          700: '#161718',
          600: '#23252a',
          500: '#383b3f'
        },
        brand: {
          500: '#e4f222',
          600: '#d4e21b',
          700: '#b8c515'
        }
      }
    },
  },
  plugins: [],
}
