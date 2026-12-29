import './fonts/fonts.css'
import './app/install'
import './app/touch'
import './index.css'
import { watchForUpdates } from './app/update'
import { mount } from './appMain'
import { appStart } from './boot'
import { dropServiceWorkers } from './serviceWorker'

// The app's script (app.html, served for /app and every address under it).
if (import.meta.env.MODE === 'phone')
  void dropServiceWorkers().catch((e: unknown) => console.warn('Could not remove the service worker:', e))
watchForUpdates()

// Every load starts on Home, at /app (src/boot.ts).
const start = appStart(location.pathname, location.search)
if (location.pathname + location.search !== start) history.replaceState(null, '', start)
mount(document.getElementById('root')!)
