import {createClient} from 'npm:@supabase/supabase-js@2.119.0'
import {backendKeys, apiKeyFetch} from '../_shared/keys.js'
import {createTokenImageHandler} from './handler.js'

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
const {adminKey, publicKey} = backendKeys(env)
const auth = {persistSession: false, autoRefreshToken: false}
const admin = createClient(env.SUPABASE_URL, adminKey, {auth, global: {fetch: apiKeyFetch(adminKey)}})
const asUser = (token: string) =>
  createClient(env.SUPABASE_URL, publicKey, {
    auth,
    global: {headers: {Authorization: `Bearer ${token}`}, fetch: apiKeyFetch(publicKey)},
  })
Deno.serve(
  createTokenImageHandler({
    admin,
    asUser,
    allowedOrigins: env.ALLOWED_ORIGINS.split(',')
      .map(x => x.trim())
      .filter(Boolean),
  })
)
