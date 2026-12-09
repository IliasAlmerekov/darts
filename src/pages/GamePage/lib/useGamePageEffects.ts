import { useEffect } from "react";
import { ROUTES } from "@/lib/router/routes";
import { unlockSounds } from "@/shared/services/browser/soundPlayer";

interface UseGameSummaryNavigationOptions {
  gameId: number | null;
  /** From the game session: the game is finished and every tap is acknowledged. */
  isFinished: boolean;
  /** From the game session: the last state version, which the summary's undo sends back. */
  stateVersion: string | null;
  navigate: (to: string, options?: { state?: SummaryLocationState }) => void | Promise<void>;
}

/** The route state the game page hands the summary. */
interface SummaryLocationState {
  finishedGameId: number;
  stateVersion?: string;
}

export function useInteractionSoundUnlock(): void {
  useEffect(() => {
    const handleInteraction = () => {
      unlockSounds();
    };

    window.addEventListener("pointerdown", handleInteraction, { once: true, passive: true });
    window.addEventListener("keydown", handleInteraction, { once: true });

    return () => {
      window.removeEventListener("pointerdown", handleInteraction);
      window.removeEventListener("keydown", handleInteraction);
    };
  }, []);
}

export function useGameSummaryNavigation({
  gameId,
  isFinished,
  stateVersion,
  navigate,
}: UseGameSummaryNavigationOptions): void {
  useEffect(() => {
    if (isFinished && gameId !== null) {
      const state: SummaryLocationState =
        stateVersion === null
          ? { finishedGameId: gameId }
          : { finishedGameId: gameId, stateVersion };

      void navigate(ROUTES.summary(gameId), { state });
    }
  }, [gameId, isFinished, stateVersion, navigate]);
}
