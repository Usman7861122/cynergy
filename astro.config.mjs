import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://cynergypt.com',
  redirects: {
    '/back-pain': '/what-we-treat/back-pain/',
    '/testimonials': '/patient-testimonials/',
  },
  integrations: [
    react(),
    sitemap({
      // Pages that should not be found in Google.
      filter: (page) => !/\/(home-2|404)\/?$/.test(page) && !/\/therapist-blogs\/?$/.test(page),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
