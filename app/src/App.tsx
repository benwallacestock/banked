import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject, RouterProvider } from 'react-router'
import { Announcer } from './app/Announcer'
import { GameProvider } from './app/GameContext'
import { NavShell, useNavState } from './app/nav'
import { APP_BASE } from './boot'
import { ChangeHand } from './screens/ChangeHand'
import { Entry } from './screens/Entry'
import { GameOver } from './screens/GameOver'
import { PastGameResult, Players } from './screens/History'
import { Home } from './screens/Home'
import { PlayerPage } from './screens/PlayerPage'
import { Round } from './screens/Round'
import { Setup } from './screens/Setup'

export const routes: RouteObject[] = [
  {
    element: <NavShell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/setup', element: <Setup /> },
      { path: '/round', element: <Round /> },
      { path: '/hand', element: <Entry /> },
      // Standings (D11) is retired: the round screen is the one list of
      // players. An old link or history entry goes to the round, which sends
      // a finished game on to its result.
      { path: '/standings', element: <ToRound /> },
      { path: '/round-done', element: <Round done /> },
      { path: '/hands/:playerId', element: <ChangeHand /> },
      { path: '/game-over', element: <GameOver /> },
      // The history is Home's list now.
      { path: '/history', element: <Navigate to="/" replace /> },
      { path: '/history/players', element: <Players /> },
      { path: '/players/:personId', element: <PlayerPage /> },
      { path: '/history/:gameId', element: <PastGameResult /> },
      { path: '*', element: <Home /> },
    ],
  },
]

// To the round, keeping the way back (nav.tsx).
function ToRound() {
  return <Navigate to="/round" replace state={useNavState()} />
}

type Router = ReturnType<typeof createBrowserRouter>

export function App({ router, storage }: { router: Router; storage?: Storage }) {
  return (
    <GameProvider storage={storage}>
      <Announcer>
        <RouterProvider router={router} />
      </Announcer>
    </GameProvider>
  )
}

// The app lives under /app ('/' is the landing page): every path in it is
// written from the app's own root, and the router adds the base.
export function browserRouter(): Router {
  return createBrowserRouter(routes, { basename: APP_BASE })
}

// For tests: the app at a given path, in memory.
export function memoryRouter(path = '/'): Router {
  return createMemoryRouter(routes, { initialEntries: [path] })
}
