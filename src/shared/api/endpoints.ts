// Paths shared by 2+ files in shared/api/. A path used by one file stays in that file.

export const GAME_ENDPOINT = (id: number): string => `/game/${id}`;
