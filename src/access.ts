/** Build-time presentation only; PostgreSQL independently enforces cloud access. */
export const freeAccess = import.meta.env.VITE_FREE_ACCESS === 'true';
