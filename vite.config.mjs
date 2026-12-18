import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

import { operationsProxy } from './server/proxy.mjs'
import { publicPages } from './scripts/public-pages.mjs'

const apps = readdirSync('apps', { withFileTypes: true }).filter(entry => entry.isDirectory())

export default defineConfig({
  base: './',
  plugins:[publicPages(process.cwd())],
  server: {proxy:operationsProxy,watch:{ignored:['**/dist/**']}},
  preview: {proxy:operationsProxy},
  define: { 'import.meta.env.VITE_DIRECTORY': JSON.stringify('true') },
  build: {
    rolldownOptions: {
      input: ['index.html', ...apps.map(app => `apps/${app.name}/index.html`),
        ...readdirSync('products',{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>`products/${entry.name}/index.html`)]
    }
  }
})
