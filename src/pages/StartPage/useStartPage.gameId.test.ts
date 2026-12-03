// @vitest-environment jsdom
import { FakeEventSource } from "@/test/FakeEventSource";
/**
 * TDD — Ticket 4: Single source of truth for gameId
 *
 * Rule: the page reads the game id from the route param. The route loader has already
 * matched it to the tablet game; the store ($invitation) is cache/preload only.
 */

import { cleanup, renderHook } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/shared/query/queryClient";
import React from "react";
import { useStartPage } from "./useStartPage";
import { queryClient } from "@/shared/query/queryClient";
import { createFetchStub } from "@/test/fetchStub";
import {
  resetRoomStore,
  resetGameStore,
  resetPreCreateGameSettings,
  setInvitation,
} from "@/shared/store";
import { buildGameThrowsResponse } from "@/shared/types/game.test-support";

// ---------------------------------------------------------------------------
// FakeEventSource — browser API boundary stub
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// MockAudio — browser API boundary stub
// ---------------------------------------------------------------------------

class MockAudio {
  volume = 1;
  play = vi.fn().mockResolvedValue(undefined);
  constructor() {}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWrapper(
  path: string,
): ({ children }: { children: React.ReactNode }) => React.ReactElement {
  const queryClient = createQueryClient();

  return function Wrapper({ children }: { children: React.ReactNode }): React.ReactElement {
    const router = createMemoryRouter(
      [
        { path: "/start/:id", element: React.createElement(React.Fragment, null, children) },
        { path: "/start", element: React.createElement(React.Fragment, null, children) },
      ],
      { initialEntries: [path] },
    );

    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    );
  };
}

// ─── shared beforeEach/afterEach ─────────────────────────────────────────────

function sharedBeforeEach(): void {
  vi.clearAllMocks();
  FakeEventSource.last = null;
  sessionStorage.clear();
  resetRoomStore();
  resetGameStore();
  resetPreCreateGameSettings();
  queryClient.clear();
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("Audio", MockAudio);
  const fetchStub = createFetchStub();
  fetchStub.respond("GET", "/api/game/42", {
    body: buildGameThrowsResponse({ id: 42, status: "lobby" }),
  });
  vi.stubGlobal("fetch", fetchStub.fetch);
}

function sharedAfterEach(): void {
  // Unmount before the store resets: a mounted page would re-render outside act().
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  resetRoomStore();
  resetGameStore();
}

// ─── useStartPage — gameId derivation ────────────────────────────────────────

describe("useStartPage — gameId is derived exclusively from URL param", () => {
  beforeEach(sharedBeforeEach);
  afterEach(sharedAfterEach);

  it("should return gameId from URL param when route contains a valid id", () => {
    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/42"),
    });

    expect(result.current.gameId).toBe(42);
  });

  it("should return null gameId when URL param is absent, even if invitation has a gameId", () => {
    // URL has no id — invitation gameId must NOT be used as authoritative gameId
    setInvitation({ gameId: 99, invitationLink: "/invite/99" });

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start"),
    });

    expect(result.current.gameId).toBeNull();
  });

  it("should use URL param gameId even when invitation holds a different gameId", () => {
    // URL param is authoritative — invitation value must be ignored for gameId
    setInvitation({ gameId: 99, invitationLink: "/invite/99" });

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/42"),
    });

    expect(result.current.gameId).toBe(42);
  });

  it("should return null gameId when URL param is invalid (non-numeric)", () => {
    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/not-a-number"),
    });

    expect(result.current.gameId).toBeNull();
  });
});
