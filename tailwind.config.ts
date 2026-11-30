import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from 'tailwindcss';

const root = path.dirname(fileURLToPath(import.meta.url));
const v = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: [path.join(root, 'client/index.html'), path.join(root, 'client/src/**/*.{ts,tsx}')],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        background: v('background'),
        foreground: v('foreground'),
        card: v('card'),
        muted: v('muted'),
        'muted-foreground': v('muted-foreground'),
        border: v('border'),
        accent: v('accent'),
        primary: v('primary'),
        'primary-foreground': v('primary-foreground'),
        sidebar: v('sidebar'),
        good: v('good'),
        warn: v('warn'),
        bad: v('bad'),
        info: v('info'),
      },
      borderRadius: { xl: '0.875rem', '2xl': '1.125rem' },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-up': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
      },
      // fade-up is a CSS animation: content shows even if it never runs, and "backwards" only styles the start.
      animation: { shimmer: 'shimmer 1.6s infinite', 'fade-up': 'fade-up 0.2s ease-out backwards' },
    },
  },
  plugins: [],
} satisfies Config;
