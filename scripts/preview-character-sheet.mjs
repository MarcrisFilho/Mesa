// Optional isolated fixture server, loopback only. Does not read .env or call Supabase.
import {build} from 'esbuild'
import {mkdtemp, writeFile, readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
const dir = await mkdtemp(join(tmpdir(), 'mesa-character-preview-'))
await build({
  entryPoints: ['tests/fixtures/character-preview.jsx'],
  bundle: true,
  format: 'esm',
  outfile: join(dir, 'preview.js'),
  external: ['/assets/*'],
  loader: {'.js': 'jsx'},
  define: {'process.env.NODE_ENV': '"development"'},
  jsx: 'automatic',
  plugins: [
    {
      name: 'offline-preview',
      setup(build) {
        build.onResolve({filter: /context\/AuthContext(?:\.jsx)?$/}, () => ({path: 'auth', namespace: 'offline'}))
        build.onResolve({filter: /lib\/supabase(?:\.js)?$/}, () => ({path: 'supabase', namespace: 'offline'}))
        build.onLoad({filter: /.*/, namespace: 'offline'}, ({path}) => ({
          resolveDir: process.cwd(),
          contents:
            path === 'auth'
              ? "import {createContext,useContext} from 'react';export const AuthContext=createContext(null);export const useAuth=()=>useContext(AuthContext)"
              : 'export const supabase=null;export const isSupabaseConfigured=false',
        }))
      },
    },
  ],
})
await writeFile(
  join(dir, 'index.html'),
  '<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script type="module" src="/preview.js"></script></html>'
)
createServer(async (req, res) => {
  const name = req.url.split('?')[0],
    file = ['/preview.js', '/preview.css'].includes(name) ? name.slice(1) : 'index.html'
  if (name.startsWith('/assets/') && !name.includes('..')) {
    const types = {'.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg'}
    try {
      res.setHeader('Content-Type', types[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream')
      res.end(await readFile(join('public', name)))
    } catch {
      res.statusCode = 404
      res.end()
    }
    return
  }
  try {
    res.setHeader(
      'Content-Type',
      file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'
    )
    res.end(await readFile(join(dir, file)))
  } catch {
    res.statusCode = 404
    res.end()
  }
}).listen(5177, '127.0.0.1', () =>
  console.log('Prévia fictícia local: http://127.0.0.1:5177 · ?create / ?readonly / ?conflict / ?fail')
)
