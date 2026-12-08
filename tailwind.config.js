/** Tailwind build config. Run `npm run build:css` after changing classes in index.html or js/. */
module.exports = {
  content: ['./index.html', './js/**/*.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'] },
      colors: { navy: { 900: '#0F172A', 800: '#1E293B', 700: '#334155' } }
    }
  }
};
