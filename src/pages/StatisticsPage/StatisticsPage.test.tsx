// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PLAYER_STATS_PARAMS } from "@/shared/query/statistics.queries";
import StatisticsPage from "./StatisticsPage";

// ── Nanostores ──────────────────────────────────────────────────────────────
vi.mock("@nanostores/react", () => ({
  useStore: () => null,
}));

// ── Layout / shared UI ──────────────────────────────────────────────────────
vi.mock("@/shared/ui/admin-layout", () => ({
  AdminLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/shared/ui/statistics-header-controls", () => ({
  StatisticsHeaderControls: ({
    title,
    onSortChange,
  }: {
    title: string;
    onSortChange?: (v: string) => void;
  }) => (
    <div>
      <h1>{title}</h1>
      {onSortChange && (
        <button type="button" onClick={() => onSortChange("score")}>
          Sort by score
        </button>
      )}
    </div>
  ),
}));

vi.mock("@/shared/ui/pagination", () => ({
  Pagination: ({ children }: { children: React.ReactNode }) => <nav>{children}</nav>,
  PaginationContent: ({ children }: { children: React.ReactNode }) => <ul>{children}</ul>,
  PaginationItem: ({ children }: { children: React.ReactNode }) => <li>{children}</li>,
  PaginationPrevious: ({ onClick, disabled }: { onClick: () => void; disabled: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      Previous
    </button>
  ),
  PaginationNext: ({ onClick, disabled }: { onClick: () => void; disabled: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      Next
    </button>
  ),
}));

// Vite inlines small SVGs as data URLs; the file name keeps the assertions readable.
vi.mock("@/assets/icons/user-blue.svg", () => ({ default: "user-blue.svg" }));

// ── Hook mock ────────────────────────────────────────────────────────────────
const usePlayerStatsMock = vi.fn();

vi.mock("./usePlayerStats", () => ({
  usePlayerStats: (...args: unknown[]) => usePlayerStatsMock(...args),
}));

const PLAYERS = [
  { id: 1, playerId: 1, name: "Alice", scoreAverage: 55.5, gamesPlayed: 10 },
  { id: 2, playerId: 2, name: "Bob", scoreAverage: 40.0, gamesPlayed: 5 },
];

function renderPage() {
  return render(
    <MemoryRouter>
      <StatisticsPage />
    </MemoryRouter>,
  );
}

describe("StatisticsPage", () => {
  beforeEach(() => {
    usePlayerStatsMock.mockReset();
  });

  it("should render empty page without error when data is being fetched", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: true,
      error: null,
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/no player statistics/i)).toBeNull();
  });

  it("should render player list when data loads successfully", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("should keep rendering the current player list while the next query is loading", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: true,
      error: null,
      stats: PLAYERS,
      total: 20,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("should render error message when hook reports a failure", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByText("Could not load player statistics")).toBeTruthy();
  });

  it("should render retry button when hook reports a failure", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
  });

  it("should call retry when retry button is clicked", () => {
    const retryMock = vi.fn();
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: retryMock,
    });

    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    expect(retryMock).toHaveBeenCalledOnce();
  });

  it("should render empty state message when stats list is empty and no error", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByText(/no player statistics/i)).toBeTruthy();
  });

  it("should not show error or loading state when data is present", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("should display pagination with correct page info", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 25,
      retry: vi.fn(),
    });

    renderPage();

    // Page 1 of 3 (25 items, limit=10)
    expect(screen.getByText(/page 1 of/i)).toBeTruthy();
  });

  it("should update pagination state when moving between pages", () => {
    usePlayerStatsMock.mockImplementation(({ offset }: { offset: number }) => ({
      loading: false,
      error: null,
      stats:
        offset === 0
          ? PLAYERS
          : [{ id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 }],
      total: 25,
      retry: vi.fn(),
    }));

    renderPage();

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Alice")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /next/i }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 10,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Carol")).toBeTruthy();
    expect(screen.getByText(/page 2 of/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /previous/i }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText(/page 1 of/i)).toBeTruthy();
  });

  it("should first request the params the route warmup prefetches", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith(INITIAL_PLAYER_STATS_PARAMS);
  });

  it("should request the average order in score mode", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /sort by score/i }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "average:desc",
    });
  });

  it("should render rows in the order the server returned them in alphabetical mode", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: [
        { id: 2, playerId: 2, name: "Zoe", scoreAverage: 40.0, gamesPlayed: 5 },
        { id: 1, playerId: 1, name: "adam", scoreAverage: 55.5, gamesPlayed: 10 },
      ],
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    const zoe = screen.getByText("Zoe");
    const adam = screen.getByText("adam");
    expect(zoe.compareDocumentPosition(adam) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("should display player score average", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: [{ id: 1, playerId: 1, name: "Alice", scoreAverage: 55.5, gamesPlayed: 10 }],
      total: 1,
      retry: vi.fn(),
    });

    renderPage();

    const average = screen.getByRole("group", { name: "three-dart average" });
    expect(average.textContent).toBe("Ø AVG55.50");
    expect(screen.getByText("10")).toBeTruthy();
  });

  it("should show each player's avatar left of the name", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    const avatars = screen.getAllByRole("presentation");
    expect(avatars.map((image) => image.getAttribute("src"))).toEqual([
      "/api/player/1/avatar",
      "/api/player/2/avatar",
    ]);
    const [aliceAvatar, bobAvatar] = avatars;

    if (aliceAvatar === undefined || bobAvatar === undefined) {
      throw new Error("avatar missing");
    }

    const alice = screen.getByText("Alice");
    expect(
      aliceAvatar.compareDocumentPosition(alice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      alice.compareDocumentPosition(bobAvatar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("should show the user icon in the same circle when an avatar fails to load", () => {
    usePlayerStatsMock.mockReturnValue({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();
    const [aliceAvatar] = screen.getAllByRole("presentation");

    if (aliceAvatar === undefined) {
      throw new Error("avatar missing");
    }

    const circle = aliceAvatar.parentElement;

    fireEvent.error(aliceAvatar);

    const avatars = screen.getAllByRole("presentation");
    expect(avatars.map((image) => image.getAttribute("src"))).toEqual([
      "user-blue.svg",
      "/api/player/2/avatar",
    ]);
    expect(avatars[0]?.parentElement).toBe(circle);
  });
});
