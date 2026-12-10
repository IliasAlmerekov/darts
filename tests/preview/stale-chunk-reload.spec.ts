import { test, expect, type Page } from "../shared/test";
import {
  REMEMBERED_PLAYER_RESPONSE,
  mockAdminSession,
  mockRememberedPlayerSession,
} from "../shared/auth-route-mocks";
import { lobbyCurrentGame, mockCurrentGame } from "../shared/current-game-mocks";
import { mockGameState } from "../shared/game-route-mocks";
import { mockTabletGame, startedTabletGame } from "../shared/tablet-game-mocks";

const GAME_ID = 42;

function isRouteChunk(chunkName: string): (url: URL) => boolean {
  const pattern = new RegExp(String.raw`^/assets/${chunkName}-[^/]+\.js$`);

  return (url) => pattern.test(url.pathname);
}

const isGamePageChunk = isRouteChunk("GamePage");
const isStartPageChunk = isRouteChunk("StartPage");

function trackMainDocumentNavigations(page: Page): () => number {
  let navigations = 0;

  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      navigations += 1;
    }
  });

  return () => navigations;
}

async function failGamePageChunkWith404(page: Page): Promise<() => number> {
  let failedRequests = 0;

  await page.route(isGamePageChunk, async (route) => {
    failedRequests += 1;
    await route.fulfill({
      status: 404,
      contentType: "text/plain",
      body: "Not Found",
    });
  });

  return () => failedRequests;
}

async function waitForBrowserIdleTurn(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestIdleCallback(() => {
          window.setTimeout(resolve, 0);
        });
      }),
  );
}

async function mockClientLogs(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname === "/api/client-logs",
    async (route) => {
      await route.fulfill({ status: 204, body: "" });
    },
  );
}

async function mockActiveGame(page: Page, gameId: number): Promise<void> {
  await mockTabletGame(page, startedTabletGame(gameId));
  await mockGameState(page, gameId, {
    id: gameId,
    status: "started",
    currentRound: 1,
    activePlayerId: 1001,
    currentThrowCount: 0,
    players: [
      {
        id: 1001,
        name: "Alice",
        score: 301,
        isActive: true,
        isBust: false,
        isGuest: true,
        position: 1,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory: [],
      },
      {
        id: 1002,
        name: "Bob",
        score: 301,
        isActive: false,
        isBust: false,
        isGuest: true,
        position: 2,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory: [],
      },
    ],
    winnerId: null,
    settings: {
      startScore: 301,
      doubleOut: false,
      tripleOut: false,
    },
  });
}

test.describe("Stale chunk reload and GamePage warm-up", () => {
  test.beforeEach(async ({ page }) => {
    await mockClientLogs(page);
  });

  test("AC1: admin lobby requests the GamePage chunk in the background before starting a game", async ({
    page,
  }) => {
    await mockAdminSession(page);

    const gamePageChunkResponse = page.waitForResponse((response) =>
      isGamePageChunk(new URL(response.url())),
    );

    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();

    const response = await gamePageChunkResponse;

    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(/\/start$/);
  });

  test("AC2: failed GamePage warm-up on the lobby causes no reload and no visible error", async ({
    page,
  }) => {
    await mockAdminSession(page);

    const getMainDocumentNavigations = trackMainDocumentNavigations(page);
    const getFailedWarmUpRequests = await failGamePageChunkWith404(page);

    const failedWarmUpResponse = page.waitForResponse(
      (response) => isGamePageChunk(new URL(response.url())) && response.status() === 404,
    );

    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();
    await failedWarmUpResponse;
    await waitForBrowserIdleTurn(page);

    expect(getFailedWarmUpRequests()).toBeGreaterThanOrEqual(1);
    expect(getMainDocumentNavigations()).toBe(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();
  });

  test("AC3 & AC4: reloads once on a 404 GamePage chunk and shows the error boundary on a second failure within 15 seconds", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Date.now = () => 1_700_000_000_000;
    });
    await mockAdminSession(page);
    await mockActiveGame(page, GAME_ID);

    const getMainDocumentNavigations = trackMainDocumentNavigations(page);
    const getFailedChunkRequests = await failGamePageChunkWith404(page);

    await page.goto(`/game/${GAME_ID}`);

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText("Something went wrong")).toBeVisible();

    expect(getMainDocumentNavigations()).toBe(2);
    expect(getFailedChunkRequests()).toBeGreaterThanOrEqual(2);
  });

  test("AC6: player session never requests the GamePage chunk", async ({ page }) => {
    await mockRememberedPlayerSession(page, REMEMBERED_PLAYER_RESPONSE);
    await mockCurrentGame(page, lobbyCurrentGame(GAME_ID));

    const gamePageChunkRequests: Array<string> = [];

    page.on("request", (request) => {
      const url = new URL(request.url());

      if (isGamePageChunk(url)) {
        gamePageChunkRequests.push(url.pathname);
      }
    });

    const startPageWarmUpResponse = page.waitForResponse((response) =>
      isStartPageChunk(new URL(response.url())),
    );

    await page.goto("/joined");
    await expect(page.getByRole("heading", { name: "Joined game" })).toBeVisible();
    await startPageWarmUpResponse;
    await waitForBrowserIdleTurn(page);

    expect(gamePageChunkRequests).toEqual([]);
  });
});
