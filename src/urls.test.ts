import {afterEach,expect,it,vi} from 'vitest';
import {publicUrl,apiUrl} from './urls';
afterEach(()=>vi.unstubAllEnvs());
it('keeps assets inside the repository scope and APIs on the separate server',()=>{
  vi.stubEnv('BASE_URL','/Traza/');
  vi.stubEnv('VITE_API_BASE_URL','https://example.supabase.co/functions/v1/traza-api/');
  expect(publicUrl('/assets/01-real.webp')).toBe('/Traza/assets/01-real.webp');
  expect(publicUrl('icon-192.png')).toBe('/Traza/icon-192.png');
  expect(apiUrl('/api/status')).toBe('https://example.supabase.co/functions/v1/traza-api/api/status');
});
it('preserves local root hosting and same-origin API without deployment variables',()=>{
  vi.stubEnv('BASE_URL','/');vi.stubEnv('VITE_API_BASE_URL','');
  expect(publicUrl('assets/01-real.webp')).toBe('/assets/01-real.webp');
  expect(apiUrl('/api/status')).toBe('/api/status');
});
