import type React from "react";
import { Suspense, useEffect, useState } from "react";
import {
  Outlet,
  Route,
  RouterProvider,
  createBrowserRouter,
  createRoutesFromElements,
  useNavigate,
} from "react-router-dom";
import styles from "@/app/App.module.css";
import "@/app/styles/index.css";
import ErrorBoundary from "@/app/ErrorBoundary";
import ScrollToTop from "@/app/ScrollToTop";
import AdminLayoutRoute from "@/app/routes/AdminLayoutRoute";
import NotFoundPage from "@/app/routes/NotFoundPage";
import ProtectedRoutes from "@/app/ProtectedRoutes";
import TabletGameGate from "@/app/routes/TabletGameGate";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazyRoute } from "@/app/preloadErrorRecovery";
import { scheduleGamePageWarmUp, scheduleSelectiveRouteWarmUp } from "@/app/routeWarmup";
import { useStatisticsPrefetch } from "@/app/useStatisticsPrefetch";
import { gameDetailLoader } from "@/pages/GameDetailPage/gameDetailLoader";
import { startPageLoader } from "@/pages/StartPage/startPageLoader";
import { gameSummaryLoader } from "@/pages/GameSummaryPage/gameSummaryLoader";
import { gamesOverviewLoader } from "@/pages/GamesOverviewPage/gamesOverviewLoader";
import { publicProfileLoader } from "@/pages/PublicProfilePage/publicProfileLoader";
import { clearUnauthorizedHandler, setUnauthorizedHandler } from "@/shared/api";
import { ROUTES } from "@/lib/router/routes";
import { clearClientSession } from "@/lib/auth/clearClientSession";
import { queryClient } from "@/shared/query/queryClient";
import { tabletGameLoader } from "@/shared/query/tabletGameLoader";
import { UniversalSkeleton } from "@/shared/ui/skeletons";

const LoginPage = lazyRoute(() => import("@/pages/LoginPage"));
const RegisterPage = lazyRoute(() => import("@/pages/RegisterPage"));
const StartPage = lazyRoute(() => import("@/pages/StartPage/StartPage"));
const GamePage = lazyRoute(() => import("@/pages/GamePage"));
const GameSummaryPage = lazyRoute(() => import("@/pages/GameSummaryPage"));
const GameDetailPage = lazyRoute(() => import("@/pages/GameDetailPage/GameDetailPage"));
const GamesOverview = lazyRoute(() => import("@/pages/GamesOverviewPage/GamesOverviewPage"));
const SettingsPage = lazyRoute(() => import("@/pages/SettingsPage"));
const Statistics = lazyRoute(() => import("@/pages/StatisticsPage/StatisticsPage"));
const JoinedGamePage = lazyRoute(() => import("@/pages/JoinedGamePage"));
const PlayerProfile = lazyRoute(() => import("@/pages/PlayerProfilePage"));
const PublicProfile = lazyRoute(() => import("@/pages/PublicProfilePage"));

function withSuspense(element: React.ReactNode): React.JSX.Element {
  return <Suspense fallback={<UniversalSkeleton />}>{element}</Suspense>;
}

/** An admin page that follows the tablet game; its route loader reads the tablet game. */
function withTabletGame(element: React.ReactNode): React.JSX.Element {
  return withSuspense(<TabletGameGate>{element}</TabletGameGate>);
}

function AppShell(): React.JSX.Element {
  return (
    <>
      <UnauthorizedNavigationBridge />
      <ScrollToTop />
      <Outlet />
    </>
  );
}

function StatisticsPrefetch(): null {
  useStatisticsPrefetch();

  return null;
}

function GamePageWarmUp(): null {
  useEffect(() => {
    const stopGamePageWarmUp = scheduleGamePageWarmUp();

    return () => {
      stopGamePageWarmUp();
    };
  }, []);

  return null;
}

function UnauthorizedNavigationBridge(): null {
  const navigate = useNavigate();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearClientSession();
      void navigate(ROUTES.login, { state: { from: window.location.pathname }, replace: true });
    });

    return () => {
      clearUnauthorizedHandler();
    };
  }, [navigate]);

  return null;
}

type AppRouter = ReturnType<typeof createBrowserRouter>;

/** Builds the app's router. Tests replace the Statistics page through `statisticsElement`. */
export function createAppRouter(statisticsElement: React.ReactNode = <Statistics />): AppRouter {
  return createBrowserRouter(
    createRoutesFromElements(
      <Route element={<AppShell />} errorElement={<ErrorBoundary />}>
        <Route
          path={ROUTES.login}
          element={withSuspense(<LoginPage />)}
          errorElement={<ErrorBoundary />}
        />
        <Route
          path={ROUTES.register}
          element={withSuspense(<RegisterPage />)}
          errorElement={<ErrorBoundary />}
        />

        <Route
          element={<ProtectedRoutes allowedRoles={["ROLE_ADMIN"]} />}
          errorElement={<ErrorBoundary />}
        >
          <Route
            path={ROUTES.gamePattern}
            element={withTabletGame(<GamePage />)}
            loader={tabletGameLoader("game")}
            hydrateFallbackElement={<UniversalSkeleton />}
            errorElement={<ErrorBoundary />}
          />
          <Route
            path={ROUTES.summaryPattern}
            element={withTabletGame(<GameSummaryPage />)}
            loader={gameSummaryLoader}
            hydrateFallbackElement={<UniversalSkeleton />}
            errorElement={<ErrorBoundary />}
          />
          <Route element={<AdminLayoutRoute />} errorElement={<ErrorBoundary />}>
            <Route
              path={`${ROUTES.start()}/:id?`}
              element={
                <>
                  <GamePageWarmUp />
                  {withTabletGame(<StartPage />)}
                </>
              }
              loader={startPageLoader}
              hydrateFallbackElement={<UniversalSkeleton />}
              errorElement={<ErrorBoundary />}
            />
            <Route
              path={ROUTES.detailsPattern}
              element={withSuspense(<GameDetailPage />)}
              loader={gameDetailLoader}
              errorElement={<ErrorBoundary />}
            />
            <Route
              path={ROUTES.gamesOverview}
              element={withSuspense(<GamesOverview />)}
              loader={gamesOverviewLoader}
              errorElement={<ErrorBoundary />}
            />
            <Route
              path={`${ROUTES.settings()}/:id?`}
              element={withTabletGame(<SettingsPage />)}
              loader={tabletGameLoader("settings")}
              hydrateFallbackElement={<UniversalSkeleton />}
              errorElement={<ErrorBoundary />}
            />
            <Route
              path={ROUTES.statistics}
              element={withSuspense(statisticsElement)}
              errorElement={<ErrorBoundary />}
            />
          </Route>
        </Route>

        <Route
          element={<ProtectedRoutes allowedRoles={["ROLE_PLAYER"]} />}
          errorElement={<ErrorBoundary />}
        >
          <Route
            path={ROUTES.joined}
            element={withSuspense(<JoinedGamePage />)}
            errorElement={<ErrorBoundary />}
          />
          <Route
            path={ROUTES.playerProfile}
            element={withSuspense(<PlayerProfile />)}
            errorElement={<ErrorBoundary />}
          />
          <Route
            path={ROUTES.publicProfilePattern}
            element={withSuspense(<PublicProfile />)}
            loader={publicProfileLoader}
            hydrateFallbackElement={<UniversalSkeleton />}
            errorElement={<ErrorBoundary />}
          />
        </Route>

        <Route path="*" element={<NotFoundPage />} errorElement={<ErrorBoundary />} />
      </Route>,
    ),
  );
}

interface AppProps {
  /** A router from `createAppRouter`, which a test keeps to wait for its loaders. */
  router?: AppRouter;
}

function App({ router: givenRouter }: AppProps): React.JSX.Element {
  const [router] = useState(() => givenRouter ?? createAppRouter());

  useEffect(() => {
    const stopRouteWarmUp = scheduleSelectiveRouteWarmUp();

    return () => {
      stopRouteWarmUp();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <StatisticsPrefetch />
      <div className={styles.root}>
        <RouterProvider router={router} />
      </div>
    </QueryClientProvider>
  );
}

export default App;
