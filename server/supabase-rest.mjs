// Modern sb_secret/sb_publishable keys are not JWTs. Legacy keys still use Bearer.
export function supabaseHeaders(key) {
  return { apikey: key, ...(/^sb_(secret|publishable)_/.test(key) ? {} : { Authorization: `Bearer ${key}` }) };
}
