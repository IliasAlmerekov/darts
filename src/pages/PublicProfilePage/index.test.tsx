// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { ROUTES } from "@/lib/router/routes";
import { queryClient } from "@/shared/query/queryClient";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import {
  buildAuthenticatedPlayer,
  buildEmptyPlayerProfileStats,
  buildPlayerPublicProfile,
} from "@/shared/types/player.test-support";
import userIcon from "@/assets/icons/user-blue.svg";
import { createFetchStub } from "@/test/fetchStub";
import { settleRouter } from "@/test/settleRouter";
import PublicProfilePage from ".";
import { publicProfileLoader } from "./publicProfileLoader";
import { UniversalSkeleton } from "@/shared/ui/skeletons";

type Router = ReturnType<typeof createMemoryRouter>;

async function renderPage(playerId = 7): Promise<Router> {
  const router = createMemoryRouter(
    [
      { path: ROUTES.playerProfile, element: <p>Own Player profile</p> },
      {
        path: ROUTES.publicProfilePattern,
        hydrateFallbackElement: <UniversalSkeleton />,
        loader: publicProfileLoader,
        element: <PublicProfilePage />,
      },
    ],
    { initialEntries: [ROUTES.publicProfile(playerId)] },
  );

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await settleRouter(router);

  return router;
}

function statValue(name: string): HTMLElement {
  return screen.getByRole("group", { name });
}

function block(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

/** The decorative images before the name in the card: the avatar or its fallback icon. */
function avatarImages(): Array<HTMLElement> {
  const card = screen.getByRole("region", { name: "Player stats" });
  const name = within(card).getByRole("heading", { level: 2 });

  return within(card)
    .getAllByRole("presentation")
    .filter((image) => image.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe("PublicProfilePage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  let logError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    logError = vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    queryClient.clear();
    fetchStub.respond("GET", "/api/login/success", { body: buildAuthenticatedPlayer() });
    fetchStub.respond("GET", "/api/player/7/profile", { body: buildPlayerPublicProfile() });
    // jsdom lacks DOMMatrixReadOnly; the sector card's positioner reads a translate from it.
    vi.stubGlobal(
      "DOMMatrixReadOnly",
      class {
        m41 = 0;
        m42 = 0;
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the other player's name, avatar and Profile statistics", async () => {
    await renderPage();

    expect(await screen.findByRole("heading", { level: 2, name: "Anna" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Anna's profile" })).toBeTruthy();
    expect(avatarImages().map((image) => image.getAttribute("src"))).toEqual([
      "/api/player/7/avatar",
    ]);
    expect(within(statValue("Games played")).getByText("18")).toBeTruthy();
    expect(statValue("Won").textContent).toBe("Won739% win rate");
    expect(within(statValue("three-dart average")).getByText("56.40")).toBeTruthy();
    expect(statValue("Checkout rate").textContent).toBe("Checkout rate32%7 / 22 checkouts");
    expect(block("Hit distribution").textContent).toContain(
      "See where Anna hits the dartboard most often.",
    );
    expect(block("Favorite doubles").textContent).toContain("D16");
    expect(block("Highest finish").textContent).toContain("121");
    expect(block("Most hit segment").textContent).toContain(
      "Anna hits segment 20 more than any other segment.",
    );
  });

  it("shows no recent games, registration date, edit control or tabs", async () => {
    await renderPage();
    await screen.findByRole("heading", { level: 2, name: "Anna" });

    expect(screen.queryByRole("list", { name: "Recent games" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Scoring trend" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Member since" })).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /log out|edit/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to my profile" }).getAttribute("href")).toBe(
      ROUTES.playerProfile,
    );
  });

  it("shows empty statistics, not an error, for a player without games", async () => {
    fetchStub.respond("GET", "/api/player/7/profile", {
      body: buildPlayerPublicProfile({ stats: buildEmptyPlayerProfileStats() }),
    });

    await renderPage();

    const gamesPlayed = await screen.findByRole("group", { name: "Games played" });
    expect(within(gamesPlayed).getByText("0")).toBeTruthy();
    expect(within(statValue("three-dart average")).getByText("–")).toBeTruthy();
    expect(block("Favorite doubles").textContent).toBe(
      "Favorite doublesNo double-out checkouts yet",
    );
    expect(block("Highest finish").textContent).toBe("Highest finishNo finish yet");
    expect(block("Most hit segment").textContent).toBe("Most hit segmentNo hits yet");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("redirects the player's own id to their own Player profile", async () => {
    const router = await renderPage(42);

    expect(await screen.findByText("Own Player profile")).toBeTruthy();
    expect(router.state.location.pathname).toBe(ROUTES.playerProfile);
    expect(fetchStub.requests.filter((request) => request.path.includes("/profile"))).toEqual([]);
  });

  it("shows a not-found state when the player has no Public profile", async () => {
    fetchStub.respond("GET", "/api/player/8/profile", {
      status: 404,
      body: { error: "PLAYER_NOT_FOUND" },
    });

    await renderPage(8);

    const notFound = await screen.findByRole("alert");
    expect(within(notFound).getByRole("heading", { name: "Player not found" })).toBeTruthy();
    expect(
      within(notFound).getByRole("link", { name: "Back to my profile" }).getAttribute("href"),
    ).toBe(ROUTES.playerProfile);
    expect(within(notFound).queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Player stats" })).toBeNull();
    expect(logError).not.toHaveBeenCalled();
  });

  it("shows an error with Retry for any other failure, and Retry asks again", async () => {
    fetchStub.respond("GET", "/api/player/7/profile", { status: 500, body: { message: "boom" } });

    await renderPage();

    const error = await screen.findByRole("alert");
    expect(
      within(error).getByRole("heading", { name: "Could not load this profile" }),
    ).toBeTruthy();

    fetchStub.respond("GET", "/api/player/7/profile", { body: buildPlayerPublicProfile() });
    fireEvent.click(within(error).getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Anna" })).toBeTruthy();
  });

  it("shows the user icon in the circle when the avatar fails to load", async () => {
    await renderPage();
    await screen.findByRole("heading", { level: 2, name: "Anna" });
    const [avatar] = avatarImages();

    if (avatar === undefined) {
      throw new Error("avatar image missing");
    }

    fireEvent.error(avatar);

    expect(avatarImages().map((image) => image.getAttribute("src"))).toEqual([userIcon]);
  });
});
