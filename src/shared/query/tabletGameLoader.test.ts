// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { queryClient } from "@/shared/query/queryClient";
import { gameQueries } from "@/shared/query/game.queries";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { fetchTabletGame, tabletGameLoader } from "./tabletGameLoader";

let fetchStub: ReturnType<typeof createFetchStub>;

function routeRequest(path: string, controller: AbortController): Request {
  return new Request(`http://localhost${path}`, { signal: controller.signal });
}

beforeEach(() => {
  fetchStub = createFetchStub();
  vi.stubGlobal("fetch", fetchStub.fetch);
  queryClient.clear();
});

describe("fetchTabletGame", () => {
  it("should not read the tablet game for a navigation replaced while it waits for an earlier cancel", async () => {
    fetchStub.respond("GET", "/api/tablet/game", () => new Promise(() => {}));
    const first = new AbortController();
    void fetchTabletGame(routeRequest("/game/3", first));
    await vi.waitFor(() => expect(fetchStub.requests).toHaveLength(1));

    first.abort();
    const second = new AbortController();
    const secondRead = fetchTabletGame(routeRequest("/game/5", second));
    second.abort();

    await expect(secondRead).resolves.toBeNull();
    expect(fetchStub.requests).toHaveLength(1);
  });
});

describe("tabletGameLoader", () => {
  it.each(
    (["game", "settings"] as const).flatMap((kind) =>
      ["abc", "0", "-5", "1e3"].map((id) => [kind, id] as const),
    ),
  )(
    "should throw a 404 response and send no request on /%s for the invalid id %s",
    async (kind, id) => {
      const loader = tabletGameLoader(kind);

      const result = Promise.resolve(
        loader(makeLoaderArgs(new Request(`http://localhost/${kind}/${id}`), { id })),
      );

      await expect(result).rejects.toMatchObject({ status: 404 });
      expect(fetchStub.requests).toEqual([]);
    },
  );

  it("should redirect a valid foreign id to the tablet game", async () => {
    fetchStub.respond("GET", "/api/tablet/game", {
      body: {
        game: { id: 7, status: "lobby" },
        lastFinishedGameId: null,
      },
    });
    const loader = tabletGameLoader("settings");

    const result = await loader(
      makeLoaderArgs(new Request("http://localhost/settings/3"), { id: "3" }),
    );

    expect(result).toBeInstanceOf(Response);

    if (!(result instanceof Response)) {
      return;
    }

    expect(result.headers.get("Location")).toBe("/settings/7");
  });
});

describe("fetchTabletGame after the clock stepped back", () => {
  it("should read the tablet game again instead of returning the cached one", async () => {
    queryClient.setQueryData(gameQueries.tablet().queryKey, {
      game: null,
      lastFinishedGameId: 5,
    });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() - 2_000);
    fetchStub.respond("GET", "/api/tablet/game", {
      body: { game: { id: 7, status: "started" }, lastFinishedGameId: 5 },
    });

    const read = await fetchTabletGame(routeRequest("/game/7", new AbortController()));

    expect(fetchStub.requests).toHaveLength(1);
    expect(read?.game).toEqual({ id: 7, status: "started" });
  });
});
