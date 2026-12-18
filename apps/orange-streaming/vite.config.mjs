import { defineConfig } from 'vite'
import {operationsProxy} from '../../server/proxy.mjs'

export default defineConfig({publicDir:'../../public',server:{proxy:operationsProxy},preview:{proxy:operationsProxy}})
