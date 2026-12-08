/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          teal: '#0D9488',
          'teal-dark': '#0F766E',
          navy: '#101827',
          blue: '#2563EB',
        },
        surface: {
          app: '#F5F7FA',
          card: '#FFFFFF',
          border: '#E2E8F0',
        },
        ink: {
          primary: '#0F172A',
          secondary: '#64748B',
        },
        status: {
          critical: '#DC2626',
          warning: '#D97706',
          success: '#059669',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
