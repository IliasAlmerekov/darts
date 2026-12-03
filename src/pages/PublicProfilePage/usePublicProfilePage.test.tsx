// @vitest-environment jsdom

import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlayerPublicProfile } from "@/shared/types/player.test-support";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import { createFetchStub } from "@/test/fetchStub";
import { usePublicProfilePage } from "./usePublicProfilePage";

describe("usePublicProfilePage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    fetchStub = createFetchStub();
    fetchStub.respond("GET", "/api/player/7/profile", { body: buildPlayerPublicProfile() });
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  function wrapper(id: string): ({ children }: { children: ReactNode }) => React.JSX.Element {
    return function Wrapper({ children }: { children: ReactNode }): React.JSX.Element {
      return (
        <QueryClientWrapper>
          <MemoryRouter initialEntries={[`/player/${id}`]}>
            <Routes>
              <Route path="/player/:id" element={children} />
            </Routes>
          </MemoryRouter>
        </QueryClientWrapper>
      );
    };
  }

  it("reads the Public profile of the route's player id", async () => {
    const { result } = renderHook(() => usePublicProfilePage(), { wrapper: wrapper("7") });

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(fetchStub.requests).toEqual([
      expect.objectContaining({
        method: "GET",
        path: "/api/player/7/profile",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    ]);
  });

  it("stays pending and reads nothing without a valid player id", () => {
    const { result } = renderHook(() => usePublicProfilePage(), { wrapper: wrapper("abc") });

    expect(result.current).toEqual({ status: "pending" });
    expect(fetchStub.requests).toEqual([]);
  });
});
