import {createClient} from 'npm:@supabase/supabase-js@2.119.0'
import {backendKeys, apiKeyFetch} from '../_shared/keys.js'
import {createDiceHandler} from './handler.js'
const env = Object.fromEntries(
  [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_SECRET_KEYS',
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_PUBLISHABLE_KEYS',
    'ALLOWED_ORIGINS',
  ].map(k => [k, Deno.env.get(k) || ''])
)
const key = backendKeys(env).adminKey
const admin = createClient(env.SUPABASE_URL, key, {
  auth: {persistSession: false, autoRefreshToken: false},
  global: {fetch: apiKeyFetch(key)},
})
Deno.serve(
  createDiceHandler({
    admin,
    allowedOrigins: env.ALLOWED_ORIGINS.split(',')
      .map(x => x.trim())
      .filter(Boolean),
    loadContext: params => admin.rpc('load_dice_context_v1', params),
  })
)
