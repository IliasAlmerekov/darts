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

const storedGameIdSchema = v.pipe(v.number(), v.finite());

const storedInvitationSchema = v.object({
  gameId: v.pipe(v.number(), v.finite()),
  invitationLink: v.pipe(v.string(), v.nonEmpty()),
});

const storedPreCreateGameSettingsSchema = v.object({
  startScore: v.pipe(v.number(), v.finite()),
  doubleOut: v.boolean(),
  tripleOut: v.boolean(),
});

interface PersistedAtom<T> {
  readonly atom: ReadableAtom<T>;
  get: () => T;
  set: (value: T) => void;
}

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

function createPersistedAtom<TSchema extends v.GenericSchema, TFallback = v.InferOutput<TSchema>>(
  storageKey: string,
  schema: TSchema,
  fallback: TFallback,
): PersistedAtom<v.InferOutput<TSchema> | TFallback> {
  type Value = v.InferOutput<TSchema> | TFallback;

  function read(): Value {
    if (!canUseSessionStorage()) {
      return fallback;
    }

    try {
      const stored = window.sessionStorage.getItem(storageKey);

      if (!stored) {
        return fallback;
      }

      const result = v.safeParse(schema, JSON.parse(stored));

      return result.success ? result.output : fallback;
    } catch (error) {
      clientLogger.error("game_session_storage_read_failed", {
        context: { storageKey },
        error,
      });

      return fallback;
    }
  }

  function persist(value: Value): void {
    if (!canUseSessionStorage()) {
      return;
    }

    try {
      if (value !== null) {
        window.sessionStorage.setItem(storageKey, JSON.stringify(value));
      } else {
        window.sessionStorage.removeItem(storageKey);
      }
    } catch (error) {
      clientLogger.error("game_session_storage_persist_failed", {
        context: { storageKey },
        error,
      });
    }
  }

  const storeAtom = atom<Value>(read());

  return {
    atom: storeAtom,
    get: () => storeAtom.get(),
    set: (value: Value) => {
      storeAtom.set(value);
      persist(value);
    },
  };
}

const currentGameIdStore = createPersistedAtom(GAME_ID_STORAGE_KEY, storedGameIdSchema, null);
const invitationStore = createPersistedAtom(INVITATION_STORAGE_KEY, storedInvitationSchema, null);

const preCreateGameSettingsStore = createPersistedAtom(
  PRE_CREATE_SETTINGS_STORAGE_KEY,
  storedPreCreateGameSettingsSchema,
  DEFAULT_PRE_CREATE_GAME_SETTINGS,
);

export const $currentGameId: ReadableAtom<number | null> = currentGameIdStore.atom;
export const $invitation: ReadableAtom<Invitation | null> = invitationStore.atom;

export const $preCreateGameSettings: ReadableAtom<CreateGameSettingsPayload> =
  preCreateGameSettingsStore.atom;

/**
 * Sets the current game id and persists it in session storage.
 */
export function setCurrentGameId(gameId: number | null): void {
  if (currentGameIdStore.get() === gameId) {
    return;
  }

  currentGameIdStore.set(gameId);
}

/**
 * Takes the server's current game as the truth. An invitation for another game is stale,
 * and the start page would show its room instead of following the current game.
 */
export function setServerCurrentGameId(gameId: number | null): void {
  const invitation = invitationStore.get();

  if (invitation !== null && invitation.gameId !== gameId) {
    setInvitation(null);
  }

  setCurrentGameId(gameId);
}

/**
 * Stores the current invitation and updates the game id if provided.
 */
export function setInvitation(invitation: Invitation | null): void {
  const current = invitationStore.get();

  const invitationUnchanged =
    current?.gameId === invitation?.gameId &&
    current?.invitationLink === invitation?.invitationLink;

  const invitationGameId = invitation?.gameId;

  if (!invitationUnchanged) {
    invitationStore.set(invitation);
  }

  if (invitationGameId !== undefined) {
    setCurrentGameId(invitationGameId);
  }
}

/**
 * Stores the draft settings used before a room exists.
 */
export function setPreCreateGameSettings(settings: CreateGameSettingsPayload): void {
  preCreateGameSettingsStore.set(settings);
}

/**
 * Resets the pre-create settings draft to defaults.
 */
export function resetPreCreateGameSettings(): void {
  setPreCreateGameSettings(DEFAULT_PRE_CREATE_GAME_SETTINGS);
}

/**
 * Clears room-related store state and persisted game id.
 */
export function resetRoomStore(): void {
  setCurrentGameId(null);
  setInvitation(null);
}
