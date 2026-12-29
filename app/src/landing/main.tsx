import '../fonts/fonts.css'
import '../index.css'
import '../app/install'
import '../app/touch'
import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { watchForUpdates } from '../app/update'
import { isStandalone, landingRedirect } from '../boot'
import { LOADERS } from './loaders'
import { pageAt } from './pages'

// The public pages' script (index.html and the files prerender.ts writes
// from it). Each page's HTML is already drawn; this loads that page's
// component, in its own chunk, and hydrates it. The dev server has no
// prerender, so there it draws the page itself.

const redirect = landingRedirect(location.pathname, location.search, isStandalone())
if (redirect) location.replace(redirect)
else {
  watchForUpdates('page')
  const page = pageAt(location.pathname)
  const load = page && LOADERS[page.module]
  const root = document.getElementById('root')!
  if (load)
    void load().then(({ default: Page }) => {
      const tree = (
        <StrictMode>
          <Page />
        </StrictMode>
      )
      if (root.firstElementChild) hydrateRoot(root, tree)
      else createRoot(root).render(tree)
    })
}
