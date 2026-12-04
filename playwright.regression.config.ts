import {defineConfig} from '@playwright/test';
import base from './playwright.config';
export default defineConfig({...base,
 testMatch:['**/e2e.spec.ts','**/continuation.spec.ts','**/advanced.spec.ts','**/planner-ui.spec.ts','**/program-ui.spec.ts'],
 outputDir:'artifacts/regression-tests',timeout:90000,
 use:{...base.use,baseURL:'http://127.0.0.1:4173'},
 webServer:{command:'npm run preview -- --host 127.0.0.1',url:'http://127.0.0.1:4173',reuseExistingServer:true},
});
