import type { Page } from "@playwright/test";

interface PlayerProfileParticipantBody {
  playerId: number | null;
  displayName: string | null;
  placement: number | null;
  isSelf: boolean;
}

interface PlayerProfileGameBody {
  gameId: number;
  finishedAt: string | null;
  placement: number | null;
  roundAverage: number;
  participantsCount: number;
  participants: Array<PlayerProfileParticipantBody>;
}

interface PlayerProfileStatsBody {
  gamesPlayed: number;
  scoreAverage: number | null;
  wins: number;
  winRate: number | null;
  checkoutRate: number | null;
  checkoutHits: number;
  checkoutAttempts: number;
  hitDistribution: Array<{ field: string; hits: number }>;
  hitDistributionByOutRule: Record<
    "singleout" | "doubleout" | "tripleout",
    Array<{ field: string; hits: number }>
  >;
  mostHitSegment: { segment: string; hits: number; share: number } | null;
  favoriteDoubles: Array<{ double: string; hits: number; attempts: number; hitRate: number }>;
  highestFinish: { score: number; darts: number; throws: Array<string> } | null;
}

/** Body of `GET /api/player/profile`. */
interface PlayerProfileBody {
  stats: PlayerProfileStatsBody;
  recentGames: Array<PlayerProfileGameBody>;
  registeredAt: string | null;
}

const BOARD_FIELDS = [
  ...Array.from({ length: 20 }, (_, index) =>
    ["S", "D", "T"].map((ring) => `${ring}${index + 1}`),
  ).flat(),
  "BULL",
  "BULLSEYE",
];

export const PLAYER_PROFILE: PlayerProfileBody = {
  stats: {
    gamesPlayed: 18,
    scoreAverage: 56.4,
    wins: 7,
    winRate: 38.9,
    checkoutRate: 31.8,
    checkoutHits: 7,
    checkoutAttempts: 22,
    hitDistribution: BOARD_FIELDS.map((field) => ({ field, hits: field === "T20" ? 96 : 12 })),
    // Double out holds 60 of the 96 T20 hits and single out the rest; no game used triple out.
    hitDistributionByOutRule: {
      singleout: BOARD_FIELDS.map((field) => ({ field, hits: field === "T20" ? 36 : 12 })),
      doubleout: BOARD_FIELDS.map((field) => ({ field, hits: field === "T20" ? 60 : 0 })),
      tripleout: BOARD_FIELDS.map((field) => ({ field, hits: 0 })),
    },
    mostHitSegment: { segment: "20", hits: 96, share: 7.4 },
    favoriteDoubles: [{ double: "D16", hits: 4, attempts: 11, hitRate: 36.4 }],
    highestFinish: { score: 121, darts: 3, throws: ["T20", "S11", "BULLSEYE"] },
  },
  recentGames: [
    {
      gameId: 31,
      finishedAt: "2026-10-20T18:42:00+00:00",
      placement: 2,
      roundAverage: 45.3,
      participantsCount: 3,
      participants: [
        { playerId: 7, displayName: "Anna", placement: 1, isSelf: false },
        { playerId: 23, displayName: "Captain Double", placement: 2, isSelf: true },
        { playerId: null, displayName: "Guest", placement: 3, isSelf: false },
      ],
    },
  ],
  registeredAt: "2026-09-01T08:15:00+00:00",
};

/**
 * Answers the Player profile's requests: the profile with `PLAYER_PROFILE`, and the avatar
 * with `404`, so the card shows the user icon of a player without a picture.
 */
export async function mockPlayerProfile(page: Page): Promise<void> {
  await page.route("**/api/player/profile", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(PLAYER_PROFILE),
    });
  });
  await mockMissingAvatars(page);
}

/** Answers every avatar request with `404`, so each player shows the user icon. */
export async function mockMissingAvatars(page: Page): Promise<void> {
  await page.route("**/api/player/*/avatar", async (route) => {
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        error: "PLAYER_NOT_FOUND",
        message: "Avatar not found.",
      }),
    });
  });
}
