import { useEffect, useState } from "react";

/**
 * Returns `text` one frame late, so a live region mounts empty and receives its text after.
 * Screen readers announce changes to a live region, not a region that appears filled.
 */
export function useLiveRegionText(text: string | null | undefined): string | null {
  const [announcedText, setAnnouncedText] = useState<string | null>(null);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setAnnouncedText(text ?? null);
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [text]);

  return announcedText;
}
