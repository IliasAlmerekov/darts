import { atom } from "nanostores";
import type { ReadableAtom } from "nanostores";
import { DEFAULT_START_SCORE } from "@/lib/game/gameMode";
import * as v from "valibot";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import type { CreateGameSettingsPayload } from "@/shared/api/game";

export interface Invitation {
  gameId: number;
  invitationLink: string;
}

export const GAME_ID_STORAGE_KEY = "darts_current_game_id";
export const INVITATION_STORAGE_KEY = "darts_current_invitation";
export const PRE_CREATE_SETTINGS_STORAGE_KEY = "darts_pre_create_game_settings";

const DEFAULT_PRE_CREATE_GAME_SETTINGS: CreateGameSettingsPayload = {
  startScore: DEFAULT_START_SCORE,
  doubleOut: false,
  tripleOut: false,
};

function isSessionStorageSecurityError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "SecurityError";
}

function canUseSessionStorage(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    // Reading the property throws a SecurityError when the browser blocks storage.
    return window.sessionStorage instanceof Storage;
  } catch (error) {
    if (isSessionStorageSecurityError(error)) {
      return false;
    }

    clientLogger.error("game_session_check_session_storage_failed", {
      error,
    });

    return false;
  }
}

const storedInvitationSchema = v.object({
  gameId: v.pipe(v.number(), v.finite()),
  invitationLink: v.pipe(v.string(), v.nonEmpty()),
});

function getStoredGameId(): number | null {
  if (!canUseSessionStorage()) {
    return null;
  }

  try {
    const stored = window.sessionStorage.getItem(GAME_ID_STORAGE_KEY);

    if (stored) {
      const parsed = Number(stored);

      return Number.isFinite(parsed) ? parsed : null;
    }
  } catch (error) {
    clientLogger.error("game_session_read_game_id_failed", {
      context: { storageKey: GAME_ID_STORAGE_KEY },
      error,
    });
  }

  return null;
}

function setStoredGameId(gameId: number | null): void {
  if (!canUseSessionStorage()) {
    return;
  }

  try {
    if (gameId !== null) {
      window.sessionStorage.setItem(GAME_ID_STORAGE_KEY, String(gameId));
    } else {
      window.sessionStorage.removeItem(GAME_ID_STORAGE_KEY);
    }
  } catch (error) {
    clientLogger.error("game_session_persist_game_id_failed", {
      context: { gameId, storageKey: GAME_ID_STORAGE_KEY },
      error,
    });
  }
}

function getStoredInvitation(): Invitation | null {
  if (!canUseSessionStorage()) {
    return null;
  }

  try {
    const stored = window.sessionStorage.getItem(INVITATION_STORAGE_KEY);

    if (!stored) {
      return null;
    }

    const result = v.safeParse(storedInvitationSchema, JSON.parse(stored));

    return result.success ? result.output : null;
  } catch (error) {
    clientLogger.error("game_session_read_invitation_failed", {
      context: { storageKey: INVITATION_STORAGE_KEY },
      error,
    });

    return null;
  }
}

function setStoredInvitation(invitation: Invitation | null): void {
  if (!canUseSessionStorage()) {
    return;
  }

  try {
    if (invitation) {
      window.sessionStorage.setItem(INVITATION_STORAGE_KEY, JSON.stringify(invitation));
    } else {
      window.sessionStorage.removeItem(INVITATION_STORAGE_KEY);
    }
  } catch (error) {
    clientLogger.error("game_session_persist_invitation_failed", {
      context: { storageKey: INVITATION_STORAGE_KEY, invitation },
      error,
    });
  }
}

const storedPreCreateGameSettingsSchema = v.object({
  startScore: v.pipe(v.number(), v.finite()),
  doubleOut: v.boolean(),
  tripleOut: v.boolean(),
});

function getStoredPreCreateGameSettings(): CreateGameSettingsPayload {
  if (!canUseSessionStorage()) {
    return DEFAULT_PRE_CREATE_GAME_SETTINGS;
  }

  try {
    const stored = window.sessionStorage.getItem(PRE_CREATE_SETTINGS_STORAGE_KEY);

    if (!stored) {
      return DEFAULT_PRE_CREATE_GAME_SETTINGS;
    }

    const result = v.safeParse(storedPreCreateGameSettingsSchema, JSON.parse(stored));

    return result.success ? result.output : DEFAULT_PRE_CREATE_GAME_SETTINGS;
  } catch (error) {
    clientLogger.error("game_session_read_pre_create_settings_failed", {
      context: { storageKey: PRE_CREATE_SETTINGS_STORAGE_KEY },
      error,
    });

    return DEFAULT_PRE_CREATE_GAME_SETTINGS;
  }
}

function setStoredPreCreateGameSettings(settings: CreateGameSettingsPayload): void {
  if (!canUseSessionStorage()) {
    return;
  }

  try {
    window.sessionStorage.setItem(PRE_CREATE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    clientLogger.error("game_session_persist_pre_create_settings_failed", {
      context: { storageKey: PRE_CREATE_SETTINGS_STORAGE_KEY, settings },
      error,
    });
  }
}

const currentGameIdAtom = atom<number | null>(getStoredGameId());
const invitationAtom = atom<Invitation | null>(getStoredInvitation());
const preCreateGameSettingsAtom = atom<CreateGameSettingsPayload>(getStoredPreCreateGameSettings());

export const $currentGameId: ReadableAtom<number | null> = currentGameIdAtom;
export const $invitation: ReadableAtom<Invitation | null> = invitationAtom;

export const $preCreateGameSettings: ReadableAtom<CreateGameSettingsPayload> =
  preCreateGameSettingsAtom;

/**
 * Sets the current game id and persists it in session storage.
 */
export function setCurrentGameId(gameId: number | null): void {
  if (currentGameIdAtom.get() === gameId) {
    return;
  }

  currentGameIdAtom.set(gameId);
  setStoredGameId(gameId);
}

/**
 * Takes the server's current game as the truth. An invitation for another game is stale,
 * and the start page would show its room instead of following the current game.
 */
export function setServerCurrentGameId(gameId: number | null): void {
  const invitation = invitationAtom.get();

  if (invitation !== null && invitation.gameId !== gameId) {
    setInvitation(null);
  }

  setCurrentGameId(gameId);
}

/**
 * Stores the current invitation and updates the game id if provided.
 */
export function setInvitation(invitation: Invitation | null): void {
  const current = invitationAtom.get();

  const invitationUnchanged =
    current?.gameId === invitation?.gameId &&
    current?.invitationLink === invitation?.invitationLink;

  const invitationGameId = invitation?.gameId;

  if (!invitationUnchanged) {
    invitationAtom.set(invitation);
    setStoredInvitation(invitation);
  }

  if (invitationGameId !== undefined) {
    setCurrentGameId(invitationGameId);
  }
}

/**
 * Stores the draft settings used before a room exists.
 */
export function setPreCreateGameSettings(settings: CreateGameSettingsPayload): void {
  preCreateGameSettingsAtom.set(settings);
  setStoredPreCreateGameSettings(settings);
}

/**
 * Resets the pre-create settings draft to defaults.
 */
export function resetPreCreateGameSettings(): void {
  setPreCreateGameSettings(DEFAULT_PRE_CREATE_GAME_SETTINGS);
}

/**
 * Reads the currently active game id from the store.
 */
export function getActiveGameId(): number | null {
  return currentGameIdAtom.get();
}

/**
 * Clears room-related store state and persisted game id.
 */
export function resetRoomStore(): void {
  setCurrentGameId(null);
  setInvitation(null);
}
