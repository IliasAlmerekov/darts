import type React from "react";
import { useRef } from "react";
import type { WinnerPlayerProps } from "@/types";
import useIsomorphicLayoutEffect from "@/lib/useIsomorphicLayoutEffect";

/**
 * Whether the user can see both the top and the bottom edge of `element`. Asks the browser
 * what it shows at those points, so the sticky keypad, a clipping scroll container and the
 * viewport edge all count, whichever of them hides the card.
 */
function isOnScreen(element: HTMLElement): boolean {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  const x = (left + right) / 2;

  return [top + 1, bottom - 1].every((y) => element.contains(document.elementFromPoint(x, y)));
}

/**
 * Keeps the active player's card in view: focuses it on a turn change and scrolls it back
 * into view after a throw when it is off screen. Attach the returned ref to that card.
 */
export function useScrollToActivePlayer(
  userMap: Array<WinnerPlayerProps>,
): React.RefObject<HTMLDivElement | null> {
  const activePlayerId = userMap.find((item) => item.isActive)?.id ?? null;
  const previousActivePlayerIdRef = useRef<number | null>(null);
  const activePlayerElementRef = useRef<HTMLDivElement | null>(null);

  // Runs after every throw, not only on a turn change: on iPad a tap stops a smooth scroll
  // midway, and the next throw has to finish the trip to the active player.
  useIsomorphicLayoutEffect(() => {
    if (activePlayerId === null) {
      previousActivePlayerIdRef.current = activePlayerId;

      return;
    }

    let firstAnimationFrameId = 0;
    let secondAnimationFrameId = 0;

    firstAnimationFrameId = window.requestAnimationFrame(() => {
      secondAnimationFrameId = window.requestAnimationFrame(() => {
        const activePlayerElement = activePlayerElementRef.current;

        if (activePlayerElement === null) {
          return;
        }

        // Recorded only once the frame runs, so a throw that cancels it still moves focus.
        const didActivePlayerChange = previousActivePlayerIdRef.current !== activePlayerId;
        previousActivePlayerIdRef.current = activePlayerId;

        if (didActivePlayerChange) {
          activePlayerElement.focus({ preventScroll: true });
        } else if (isOnScreen(activePlayerElement)) {
          return;
        }

        activePlayerElement.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest",
        });
      });
    });

    return () => {
      window.cancelAnimationFrame(firstAnimationFrameId);
      window.cancelAnimationFrame(secondAnimationFrameId);
    };
  }, [activePlayerId, userMap]);

  return activePlayerElementRef;
}
