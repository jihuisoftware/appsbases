import { defineConfig } from 'vite'
import { operationsProxy } from '../../server/proxy.mjs'
export default defineConfig({server:{proxy:operationsProxy}, preview:{proxy:operationsProxy}})
