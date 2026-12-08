import {createClient} from 'npm:@supabase/supabase-js@2.119.0'
import {backendKeys, apiKeyFetch} from '../_shared/keys.js'
import {createHandler} from './handler.js'
const env = Object.fromEntries(
  [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_ANON_KEY',
    'ALLOWED_ORIGINS',
    'LOGIN_RATE_SECRET',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_SECRET_KEYS',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_PUBLISHABLE_KEYS',
  ].map(k => [k, Deno.env.get(k) || ''])
)
const keys = backendKeys(env)
const options = (key: string) => ({
  auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
  global: {fetch: apiKeyFetch(key)},
})
Deno.serve(
  createHandler({
    env,
    admin: createClient(env.SUPABASE_URL, keys.adminKey, options(keys.adminKey)),
    authClient: () => createClient(env.SUPABASE_URL, keys.publicKey, options(keys.publicKey)),
  })
)
