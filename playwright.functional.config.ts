import {defineConfig} from '@playwright/test';
import config from './playwright.config';
export default defineConfig({...config,testMatch:'**/functional.spec.ts',timeout:120000,outputDir:'artifacts/functional-tests',use:{...config.use,baseURL:process.env.TRAZA_TEST_ORIGIN||'http://127.0.0.1:4173'},webServer:{command:'npm run preview -- --host 127.0.0.1',url:'http://127.0.0.1:4173',reuseExistingServer:true}});
