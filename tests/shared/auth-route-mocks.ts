import type { Page } from "@playwright/test";

/** The backend's 401 without a session, in the shared error body. */
const AUTHENTICATION_REQUIRED_BODY = JSON.stringify({
  success: false,
  error: "AUTHENTICATION_REQUIRED",
  message: "Authentication required.",
});

/** The backend's 401 for any failed login, in the shared error body. */
const LOGIN_INVALID_CREDENTIALS_BODY = JSON.stringify({
  success: false,
  error: "LOGIN_INVALID_CREDENTIALS",
  message: "Invalid credentials.",
});

/** Credentials typed into the login form in the mocked suite; no backend ever checks them. */
export const MOCK_LOGIN_CREDENTIALS = {
  email: "admin@example.com",
  password: "mocked-password",
} as const;

interface SessionResponse {
  success: true;
  roles: Array<string>;
  id: number;
  username: string;
  redirect: string;
}

const ADMIN_SESSION_RESPONSE: SessionResponse = {
  success: true,
  roles: ["ROLE_ADMIN", "ROLE_PLAYER"],
  id: 1,
  username: "testuser",
  redirect: "/start",
};

// A player without an invitation or a current game: the backend sends them to the profile.
const PLAYER_SESSION_RESPONSE: SessionResponse = {
  success: true,
  roles: ["ROLE_PLAYER"],
  id: 23,
  username: "Captain Double",
  redirect: "/playerprofile",
};

export async function mockAdminSession(page: Page): Promise<void> {
  await page.route("**/api/login/success", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(ADMIN_SESSION_RESPONSE),
    });
  });
}

export async function mockUnauthenticatedSession(page: Page): Promise<void> {
  await page.context().clearCookies();

  await page.route("**/api/login/success", async (route) => {
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: AUTHENTICATION_REQUIRED_BODY,
    });
  });
}

/**
 * Holds the auth check until the returned function runs, then answers it with 401.
 * Lets a spec see the login page while the check is still pending.
 */
export async function mockPendingUnauthenticatedSession(page: Page): Promise<() => void> {
  let releaseAuthCheck: () => void = () => {};

  const authCheckReleased = new Promise<void>((resolve) => {
    releaseAuthCheck = resolve;
  });

  await page.context().clearCookies();

  await page.route("**/api/login/success", async (route) => {
    await authCheckReleased;
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: AUTHENTICATION_REQUIRED_BODY,
    });
  });

  return releaseAuthCheck;
}

/** Starts signed out; after the login form posts, the session belongs to a player. */
export async function mockPlayerLoginFlow(page: Page): Promise<void> {
  await mockLoginFlow(page, PLAYER_SESSION_RESPONSE);
}

/** Starts signed out; after the login form posts, the session belongs to an admin. */
export async function mockAdminLoginFlow(page: Page): Promise<void> {
  await mockLoginFlow(page, ADMIN_SESSION_RESPONSE);
}

/**
 * Starts signed out; after the login form posts, the session belongs to the player whose
 * scanned invitation the backend joined. The login answers with the controller fallback.
 */
export async function mockInvitedPlayerLoginFlow(page: Page): Promise<void> {
  await mockLoginFlow(page, REMEMBERED_PLAYER_JOINED_RESPONSE);
}

async function mockLoginFlow(page: Page, sessionResponse: SessionResponse): Promise<void> {
  let loginCompleted = false;

  await page.context().clearCookies();

  await page.route("**/api/login/success", async (route) => {
    if (!loginCompleted) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: AUTHENTICATION_REQUIRED_BODY,
      });

      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(sessionResponse),
    });
  });

  await page.route("**/api/login", async (route) => {
    loginCompleted = true;

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      // The controller fallback: the user is logged in, the target comes from /api/login/success.
      body: JSON.stringify({
        success: true,
        id: 1,
        roles: ["ROLE_PLAYER"],
        redirect: "/api/login/success",
      }),
    });
  });
}

type InvitationError =
  "GAME_ALREADY_STARTED" | "GAME_ROOM_FULL" | "GAME_NOT_FOUND" | "GAME_JOIN_NOT_ALLOWED";

type RememberedPlayerSessionResponse = {
  success: true;
  roles: Array<string>;
  id: number;
  username: string;
  redirect: string;
  gameId?: number;
  invitationError?: InvitationError;
};

/** A player with a Remembered login; the backend redirects players to the Waiting room. */
export const REMEMBERED_PLAYER_RESPONSE: RememberedPlayerSessionResponse = {
  success: true,
  roles: ["ROLE_PLAYER"],
  id: 23,
  username: "Captain Double",
  redirect: "/joined",
};

/** A player with a Remembered login whose invite link the backend joined to `gameId`. */
export const REMEMBERED_PLAYER_JOINED_RESPONSE: RememberedPlayerSessionResponse = {
  ...REMEMBERED_PLAYER_RESPONSE,
  gameId: 42,
};

/** Answers the auth check with a remembered player. */
export async function mockRememberedPlayerSession(
  page: Page,
  response: RememberedPlayerSessionResponse = REMEMBERED_PLAYER_JOINED_RESPONSE,
): Promise<void> {
  await page.route("**/api/login/success", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
}

export async function mockFailedLogin(page: Page): Promise<void> {
  await mockUnauthenticatedSession(page);

  await page.route("**/api/login", async (route) => {
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: LOGIN_INVALID_CREDENTIALS_BODY,
    });
  });
}
