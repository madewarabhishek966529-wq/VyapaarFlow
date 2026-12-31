/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        khata: {
          bg: '#F7F4EE',
          sidebar: '#F1ECE3',
          card: '#FDFBF7',
          raised: '#EFE9DF',
          hover: '#E8E0D3',
          rule: 'rgba(31, 27, 22, 0.09)',
          'rule-strong': 'rgba(31, 27, 22, 0.16)'
        },
        ink: {
          primary: '#1F1B16',
          secondary: '#5E554A',
          muted: '#7B7266'
        },
        ochre: {
          DEFAULT: '#B45309',
          hover: '#92400E',
          dark: '#78350F',
          soft: '#FEF3C7',
          tint: 'rgba(180, 83, 9, 0.10)'
        },
        forest: {
          DEFAULT: '#15803D',
          soft: '#EAF7EE'
        },
        vermilion: {
          DEFAULT: '#B91C1C',
          soft: '#FDECEC'
        }
      },
      fontFamily: {
        sans: ['Instrument Sans', 'Noto Sans Devanagari', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      boxShadow: {
        khata: '0 1px 2px rgba(31, 27, 22, 0.05)',
        sheet: '0 10px 28px rgba(31, 27, 22, 0.09)'
      },
      transitionTimingFunction: {
        khata: 'cubic-bezier(0.22, 1, 0.36, 1)'
      }
    }
  },
  plugins: []
};
