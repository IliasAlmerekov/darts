// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import fallbackIcon from "@/assets/icons/user-blue.svg";
import { PlayerAvatar } from "./PlayerAvatar";

function avatarSource(): string | null {
  return screen.getByRole("presentation").getAttribute("src");
}

describe("PlayerAvatar", () => {
  it("loads the next player's avatar after the previous one failed", () => {
    const { rerender } = render(<PlayerAvatar playerId={1} />);
    fireEvent.error(screen.getByRole("presentation"));
    expect(avatarSource()).toBe(fallbackIcon);

    rerender(<PlayerAvatar playerId={2} />);

    expect(avatarSource()).toBe("/api/player/2/avatar");
  });

  it("shows the fallback icon without a request when there is no player id", () => {
    render(<PlayerAvatar playerId={null} />);

    expect(avatarSource()).toBe(fallbackIcon);
  });
});
