import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import '../../src/base.css'
import '../../src/styles.css'
import '../../src/theme.css'
import {MemoryRouter, Route, Routes} from 'react-router-dom'
import {QueryClientProvider} from '@tanstack/react-query'
import TabletopPage from '../../src/pages/TabletopPage.jsx'
import {AuthContext} from '../../src/context/AuthContext.jsx'
import {cacheScope, queryClient, setQueryIdentity} from '../../src/lib/query-cache.js'
import {privateImageMemoryStats, setPrivateImageScope} from '../../src/lib/private-image-cache.js'
import {campaign, principal} from './homologacao-supabase.js'

// O tour guiado abre na primeira visita; a homologação começa com ele já visto.
if (!new URLSearchParams(location.search).has('tour')) localStorage.setItem('mesa:tt-tour-v1', '1')
setQueryIdentity(cacheScope(principal.user, principal.account))
setPrivateImageScope(principal.user.id)
window.mesaFixture.imageStats = privateImageMemoryStats
function Fixture() {
  const [auth, setAuth] = useState(() => ({...principal, session: {expires_at: Math.floor(Date.now() / 1000) + 600}}))
  window.mesaFixture.renew = () => setAuth({...principal, session: {expires_at: Math.floor(Date.now() / 1000) + 900}})
  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[`/campanhas/${campaign.id}/tabletop`]}>
          <Routes>
            <Route path="/campanhas/:id/tabletop" element={<TabletopPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}
createRoot(document.getElementById('root')).render(<Fixture />)
