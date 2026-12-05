// Root-relative assets must also work under the GitHub Pages repository path.
export const publicUrl = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '');
export const appUrl = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;
export const apiUrl = (path: string) => (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') + path;
