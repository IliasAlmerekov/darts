import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, matchPath, useNavigate, useLocation } from "react-router-dom";
import { isPlainLeftClick } from "@/lib/router/isPlainLeftClick";
import { ROUTES } from "@/lib/router/routes";
import { tabletGamePath } from "@/lib/router/tabletGameRoute";
import type { TabletGame } from "@/shared/api/game";
import settingsCogInactive from "@/assets/icons/settings-inactive.svg";
import settingsCog from "@/assets/icons/settings.svg";
import dartIcon from "@/assets/icons/dart.svg";
import dartIconInactive from "@/assets/icons/dart-inactive.svg";
import statisticIcon from "@/assets/icons/statistics.svg";
import statisticIconInactive from "@/assets/icons/statistics-inactive.svg";
import styles from "./NavigationBar.module.css";
import Madebydeepblue from "@/assets/icons/madeByDeepblue.svg";
import clsx from "clsx";

interface NavigationBarProps {
  className?: string;
  tabletGame?: TabletGame | null;
}

interface Preview {
  pathname: string;
  tabId: string;
}

function NavigationBar({ className, tabletGame = null }: NavigationBarProps): React.JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const [preview, setPreview] = useState<Preview | null>(null);
  const navigationTimerRef = useRef<number | null>(null);

  const gamePath = tabletGamePath("start", tabletGame);
  const settingsPath = tabletGamePath("settings", tabletGame);

  const navItems = useMemo(
    () => [
      {
        label: "Statistics",
        activeIcon: statisticIcon,
        inActiveIcon: statisticIconInactive,
        id: "statistics",
        path: ROUTES.statistics,
      },
      {
        label: "Game",
        activeIcon: dartIcon,
        inActiveIcon: dartIconInactive,
        id: "game",
        path: gamePath,
      },
      {
        label: "Settings",
        activeIcon: settingsCog,
        inActiveIcon: settingsCogInactive,
        id: "settings",
        path: settingsPath,
      },
    ],
    [gamePath, settingsPath],
  );

  // matchPath ignores case and a trailing slash, as the router does when it renders the page.
  const isAt = (path: string): boolean => matchPath(path, location.pathname) !== null;

  const isWithin = (path: string): boolean =>
    matchPath({ path, end: false }, location.pathname) !== null;

  const getIsActive = (itemId: string, itemPath: string): boolean => {
    return (
      isAt(itemPath) ||
      (itemId === "game" && isWithin(ROUTES.start())) ||
      (itemId === "statistics" && (isAt(ROUTES.gamesOverview) || isAt(ROUTES.detailsPattern))) ||
      (itemId === "settings" && isWithin(ROUTES.settings()))
    );
  };

  // aria-current follows the real route only; the visual highlight may show a preview or fallback.
  // "page" when the link targets exactly this URL, "true" when we are elsewhere in its section.
  const activeTabId = navItems.find((item) => getIsActive(item.id, item.path))?.id ?? null;

  // A route change (e.g. Back) during the preview wins over the pending navigation.
  if (preview !== null && preview.pathname !== location.pathname) {
    setPreview(null);
  }

  const displayedTabId = preview?.tabId ?? activeTabId ?? "statistics";

  const getAriaCurrent = (itemId: string, itemPath: string): "page" | "true" | undefined => {
    if (itemId !== activeTabId) {
      return undefined;
    }

    return isAt(itemPath) ? "page" : "true";
  };

  // The cleanup runs on every route change and on unmount, and cancels the pending navigation.
  useEffect(() => {
    return () => {
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
        navigationTimerRef.current = null;
      }
    };
  }, [location.pathname]);

  const handleTabClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    path: string,
    itemId: string,
  ): void => {
    if (!isPlainLeftClick(event)) {
      // Let the browser open the link in a new tab or window.
      return;
    }

    event.preventDefault();

    if (isAt(path)) {
      return;
    }

    setPreview({ pathname: location.pathname, tabId: itemId });

    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current);
    }

    // Keep a short window for the sliding indicator to be perceptible.
    navigationTimerRef.current = window.setTimeout(() => {
      void navigate(path);
    }, 110);
  };

  return (
    <nav aria-label="Main" className={clsx(styles.navigation, className)}>
      <img className={styles.deepblueIcon} src={Madebydeepblue} alt="" />
      <div
        className={clsx(styles.navItems, {
          [styles.activeStatistics ?? ""]: displayedTabId === "statistics",
          [styles.activeGame ?? ""]: displayedTabId === "game",
          [styles.activeSettings ?? ""]: displayedTabId === "settings",
        })}
      >
        {navItems.map((item) => {
          const isDisplayedActive = displayedTabId === item.id;

          return (
            <Link
              key={item.id}
              to={item.path}
              aria-current={getAriaCurrent(item.id, item.path)}
              onClick={(event) => {
                handleTabClick(event, item.path, item.id);
              }}
              className={clsx(styles.tabButton, {
                [styles.active ?? ""]: displayedTabId === item.id,
                [styles.inactive ?? ""]: displayedTabId !== item.id,
              })}
            >
              <span className={styles.tabContent}>
                <img src={isDisplayedActive ? item.activeIcon : item.inActiveIcon} alt="" />
                <span className={styles.tabLabel}>{item.label}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export default React.memo(NavigationBar);
