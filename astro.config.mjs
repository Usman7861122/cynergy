import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';

// Date of the latest change to the site, used as <lastmod> in the sitemap.
let lastmod = new Date();
try { lastmod = new Date(execSync('git log -1 --format=%cI', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch {}
if (Number.isNaN(lastmod.getTime())) lastmod = new Date();

export default defineConfig({
  site: 'https://cynergypt.com',
  redirects: {
    '/back-pain': '/what-we-treat/back-pain/',
    '/testimonials': '/patient-testimonials/',
    // Old addresses (SEO audit, item 8)
    '/providers': '/provider/',
    '/contact': '/contact-us/',
    '/schedule-an-appointment': '/appointment/',
    '/contact-us/chelsea': '/locations/chelsea/',
    '/locations/midtown–east': '/locations/midtown-east/',
    '/locations/midtown–west': '/locations/midtown-west/',
    '/sports-performance': '/sports-performance-training/',
  },
  integrations: [
    react(),
    sitemap({
      lastmod,
      // Pages that should not be found in Google.
      filter: (page) => !/\/(home-2|404)\/?$/.test(page) && !/\/therapist-blogs\/?$/.test(page),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
