import { APP_NAME } from '../appName'
import { PRIVACY } from './pages'
import { Intro, PageShell, Part } from './Site'

// The privacy page at /privacy: Banked collects nothing, and this says so
// plainly.

// Who runs Banked, and how to reach them (given by the owner for publication).
export const OWNER = 'Ben Wallace-Stock'
export const CONTACT_EMAIL = 'mail@bnjmn.ws'
const UPDATED = '15 December 2026'

export function Privacy() {
  return (
    <PageShell page={PRIVACY}>
      <Intro title="Privacy">
        <p>Everything stays on your device. {APP_NAME} has no server of its own and collects nothing.</p>
        <p className="text-caption text-muted">Last updated {UPDATED}</p>
      </Intro>

      <Part title="On your device">
        <p>
          Games, scores, players' names and settings are saved in this browser's storage on your device, and never sent
          anywhere. Clearing this site's data in the browser, or removing the app, deletes them.
        </p>
        <p>The scan reads the camera on your device. No picture leaves it: nothing is recorded, kept or uploaded.</p>
      </Part>

      <Part title="Nothing else">
        <p>No accounts, no analytics, no cookies and no ads.</p>
      </Part>

      <Part title="Where it runs">
        <p>
          {APP_NAME} is served by Cloudflare. Like any host, Cloudflare handles the request your browser makes to fetch
          the site; see{' '}
          <a href="https://www.cloudflare.com/privacypolicy/" className="text-text underline">
            Cloudflare's privacy policy
          </a>
          . Once loaded, the app works offline.
        </p>
      </Part>

      <Part title="Who runs it">
        <p>
          {APP_NAME} is a free, unofficial score keeper for Flip 7, made and run by {OWNER} in the UK. It is not
          affiliated with the game's makers.
        </p>
        <p>
          For any question about this page, email{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-text underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Part>
    </PageShell>
  )
}

export default Privacy
