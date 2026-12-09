import { test, expect, type Page } from "../shared/test";
import {
  REMEMBERED_PLAYER_RESPONSE,
  mockAdminSession,
  mockRememberedPlayerSession,
} from "../shared/auth-route-mocks";
import { fulfillJson } from "../shared/json-response";
import { mockTabletGame, startedTabletGame } from "../shared/tablet-game-mocks";

const GAME_ID = 42;

function isGamePageChunk(url: URL): boolean {
  return /^\/assets\/GamePage-[^/]+\.js$/.test(url.pathname);
}

function isStartPageChunk(url: URL): boolean {
  return /^\/assets\/StartPage-[^/]+\.js$/.test(url.pathname);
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

  await page.route(
    (url) => url.pathname === `/api/game/${gameId}`,
    async (route) => {
      await fulfillJson(route, {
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
    },
  );
}

test.describe("Stale chunk reload and GamePage warm-up", () => {
  test.beforeEach(async ({ page }) => {
    await mockClientLogs(page);
  });

  test("AC1: admin lobby requests the GamePage chunk in the background before starting a game", async ({
    page,
  }) => {
    await mockAdminSession(page);

    const gamePageChunkRequest = page.waitForRequest((request) =>
      isGamePageChunk(new URL(request.url())),
    );

    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();

    const request = await gamePageChunkRequest;
    const response = await request.response();

    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/start$/);
  });

  test("AC2: failed GamePage warm-up on the lobby causes no reload and no visible error", async ({
    page,
  }) => {
    await mockAdminSession(page);

    let mainDocumentNavigations = 0;

    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        mainDocumentNavigations += 1;
      }
    });

    let failedWarmUpRequests = 0;

    await page.route(isGamePageChunk, async (route) => {
      failedWarmUpRequests += 1;
      await route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "Not Found",
      });
    });

    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();
    await expect.poll(() => failedWarmUpRequests).toBeGreaterThanOrEqual(1);

    expect(mainDocumentNavigations).toBe(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create Game" })).toBeVisible();
  });

  test("AC3 & AC4: reloads once on a 404 GamePage chunk and shows the error boundary on a second failure within 15 seconds", async ({
    page,
  }) => {
    await mockAdminSession(page);
    await mockActiveGame(page, GAME_ID);

    let mainDocumentNavigations = 0;

    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        mainDocumentNavigations += 1;
      }
    });

    let failedChunkRequests = 0;

    await page.route(isGamePageChunk, async (route) => {
      failedChunkRequests += 1;
      await route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "Not Found",
      });
    });

    await page.goto(`/game/${GAME_ID}`);

    // AC3: the first 404 chunk failure triggers one page reload; AC4: the second failure
    // within the 15-second suppression window shows the error boundary instead of reloading.
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText("Something went wrong")).toBeVisible();

    expect(mainDocumentNavigations).toBe(2);
    expect(failedChunkRequests).toBeGreaterThanOrEqual(2);
  });

  test("AC6: player session never requests the GamePage chunk", async ({ page }) => {
    await mockRememberedPlayerSession(page, REMEMBERED_PLAYER_RESPONSE);
    await page.route(
      (url) => url.pathname === "/api/player/current-game",
      async (route) => {
        await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
      },
    );

    const gamePageChunkRequests: Array<string> = [];

    page.on("request", (request) => {
      const url = new URL(request.url());

      if (isGamePageChunk(url)) {
        gamePageChunkRequests.push(url.pathname);
      }
    });

    // Wait for the app-wide selective warm-up (which includes StartPage) to prove idle warm-up ran.
    const startPageWarmUpRequest = page.waitForRequest((request) =>
      isStartPageChunk(new URL(request.url())),
    );

    await page.goto("/joined");
    await startPageWarmUpRequest;

    expect(gamePageChunkRequests).toEqual([]);
  });
});
