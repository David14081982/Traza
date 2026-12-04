import {defineConfig} from '@playwright/test'
import {fileURLToPath} from 'node:url'
import base from '../playwright.config'
export default defineConfig({...base,testDir:'.',testMatch:'admin-ui.spec.ts',timeout:90000,outputDir:'../artifacts/admin-ui',use:{...base.use,baseURL:'http://127.0.0.1:4177'},webServer:{command:'npx vite --config tests/admin-ui/vite.config.ts',cwd:fileURLToPath(new URL('../',import.meta.url)),url:'http://127.0.0.1:4177/tests/admin-ui/',reuseExistingServer:true,timeout:60000}})
