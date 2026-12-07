// Supabase Edge Function: gcal-token
// store: saves the long-lived Google login for the signed-in user.
// token: swaps it for a fresh one-hour Google access token.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const key = (many: string, legacy: string) => {
  try { const k = JSON.parse(Deno.env.get(many) ?? '{}')['default']; if (k) return k as string } catch { /* fall through */ }
  return Deno.env.get(legacy)!
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    // 1. Who is calling? (checked with their own login, so nobody else can use it)
    const asUser = createClient(url, key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user } } = await asUser.auth.getUser()
    if (!user) return json({ error: 'not signed in' }, 401)

    const admin = createClient(url, key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'))
    const body = await req.json().catch(() => ({}))

    if (body.action === 'store') {
      if (!body.refresh_token) return json({ error: 'missing token' }, 400)
      await admin.from('google_tokens').upsert({ user_id: user.id, refresh_token: body.refresh_token, updated_at: new Date().toISOString() })
      return json({ ok: true })
    }

    const { data: row } = await admin.from('google_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle()
    if (!row) return json({ error: 'reauth' })
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: Deno.env.get('GOOGLE_CLIENT_ID')!,
        client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!,
        refresh_token: row.refresh_token,
        grant_type: 'refresh_token',
      }),
    })
    const j = await res.json()
    if (!res.ok) {
      if (j.error === 'invalid_grant') await admin.from('google_tokens').delete().eq('user_id', user.id)
      return json({ error: 'reauth' })
    }
    return json({ access_token: j.access_token, expires_in: j.expires_in })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
