/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        orbitron: ['Orbitron', 'sans-serif'],
        outfit: ['Outfit', 'sans-serif'],
        teko: ['Teko', 'sans-serif'],
      },
      colors: {
        neon: {
          cyan: '#00f0ff',
          magenta: '#ff0055',
          yellow: '#ffe600',
          green: '#00ff66',
          purple: '#9d00ff',
        }
      },
      animation: {
        'pulse-glow': 'pulseGlow 2s infinite',
        'float-slow': 'floatSlow 4s ease-in-out infinite',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { opacity: '1', filter: 'drop-shadow(0 0 15px rgba(0,240,255,0.8))' },
          '50%': { opacity: '0.6', filter: 'drop-shadow(0 0 5px rgba(0,240,255,0.3))' },
        },
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        }
      }
    },
  },
  plugins: [],
}
