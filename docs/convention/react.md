# React

Rules for React components, hooks, and effects in this project.

## Components

- Components are plain function declarations with an explicit return type:
  `function Foo(props: FooProps): React.JSX.Element { ... }`. `React.FC` and
  `React.FunctionComponent` are not used (see `typescript.md` for the return-type rule).
- Props are a local `interface FooProps { ... }` in the same file as `Foo`, never a
  `*.types.ts` file.

## View layer

A component renders; logic lives next to it in plain functions and hooks.

- **Effects in page hooks.** A component under `src/pages/` runs no effect:
  `useEffect`, `useLayoutEffect`, `useInsertionEffect` and `useIsomorphicLayoutEffect` live
  in a `use*` hook in a `.ts` file, which the component calls
  (`src/pages/GamePage/scoreboard/useScrollToActivePlayer.ts`). Components in `src/app/`
  and `src/shared/ui/` may keep effects that only touch their own DOM.
- **No nested ternaries.** A value picked from three or more cases comes from a lookup
  object (`COPY_FEEDBACK_TEXT` in `src/pages/StartPage/qr-code/QRCode.tsx`) or a small
  function with early returns.
- **Visibility at the call site.** The parent decides whether a component renders. A
  component takes no `isVisible`, `visible`, `isShown`, `shouldShow` or `shouldRender` prop.
- **UI kit behind `shared/ui`.** Only `src/shared/ui/` imports `@fujiui/react`. Other code
  renders the shared component, or a new one is added there first.

## Memoization

`React.memo` is the convention; `memo` imported bare from `"react"` is not. Three forms:

```tsx
// 1. Inline named (tiny component near its use)
const GamesPagination = React.memo(function GamesPagination({ ... }: GamesPaginationProps) { ... });

// 2. Wrap-and-export (long component body)
function JoiningScreen(props: JoiningScreenProps): React.JSX.Element { ... }
export default React.memo(JoiningScreen);

// 3. Custom equality, only when the default shallow compare is wrong
export const LivePlayersList = React.memo(LivePlayersListComponent, (prev, next) => {
  // short structural compare
});
```

## Refs

A component that renders a single DOM element a parent must reach takes `ref` as a normal
prop: its props type includes `React.ComponentProps<"ul">`, which carries `ref`, and the
component spreads the props onto the element (`PaginationContent` in
`src/shared/ui/pagination/Pagination.tsx`). `React.forwardRef` is
not used.

## Hooks

- **Location:** a page-private hook lives in the page root when the entry calls it, and in
  the folder of the part it serves otherwise (`architecture.md`, "Page structure"). A
  hook used by 2+ pages moves to `src/shared/hooks/`. App-shell hooks live in `src/app/`
  (`useStatisticsPrefetch.ts`).
- **Return shape:** a hook that returns more than one value declares
  `interface Use<Name>Result { ... }` and annotates its return type with it
  (`src/pages/GamePage/useGameSession.ts`).
- **Pure helpers get their own file.** A `use*` file holds hooks; a pure function moves to
  its own file in the same folder, or to `src/shared/lib/`.

## Server reads

Server reads go through TanStack Query: `docs/convention/api.md`, "Server reads: TanStack
Query". The rules below cover the fetches still made in effects (the game page's throw
queue, optimistic throws, and undo).

## Effects

- `src/shared/hooks/useEventSource.ts` is the cleanup pattern for subscriptions: an
  `isDisposed` flag plus a captured `cleanupSource` that the effect's cleanup calls.
- A fetch inside an effect gets an `AbortController`: pass `controller.signal` to the API
  function and abort in the cleanup.

  ```ts
  useEffect(() => {
    const controller = new AbortController();
    void fetchGameData(controller.signal);
    return () => controller.abort();
  }, [fetchGameData]);
  ```

- Layout effects use `useIsomorphicLayoutEffect` from `@/lib/useIsomorphicLayoutEffect`;
  `useLayoutEffect` is imported only by that wrapper, because it breaks Vitest `node`
  environments.
- `react-hooks/exhaustive-deps` stays on, with no disable comments. A value that must not
  retrigger an effect goes in a ref, a `.get()` store snapshot, or a separate effect.

## Reading store state

Full rules in `state.md`:

- A value that drives rendering or memo deps: `useStore($atom)`.
- A one-shot read inside an event handler, async callback, route loader, or an effect body
  that compares then decides: `$atom.get()`.
- `$atom.get()` never feeds render output or a `useMemo`.

## Lists

`key` is a stable id. The one exception is a static placeholder list that never reorders or
changes count; today that is only `src/shared/ui/skeletons/StartPageSkeleton.tsx`.

## Routing components

The router itself is in `architecture.md`. The components under `src/app/`:

- **`ProtectedRoutes`** wraps routes in `App.tsx` with a typed `allowedRoles?: Array<Role>` prop
  (default `["ROLE_ADMIN"]`). While auth is checking, it returns the page's skeleton
  from `@/shared/ui/skeletons`, not a spinner. A failed check shows an error with Retry, not
  the login page, and only Retry checks again. After the check it renders `<Outlet />` or `<Navigate />`.
- **`ScrollToTop`** is a side-effect-only component that returns `null`: it reads
  `location.pathname` via `useLocation()`, scrolls on change, and logs fallback failures
  through `clientLogger`. A new side-effect mounter copies this shape.
- **`ErrorBoundary`** in `src/app/ErrorBoundary.tsx` is the React Router `errorElement`, a
  function component on `useRouteError()` and `isRouteErrorResponse`. Route boundaries
  follow the placement in `architecture.md`. A class-based boundary needs the user's approval first.
- **`TabletGameGate`** in `src/app/routes/` wraps the pages of `/start`, `/game`,
  `/settings` and `/summary`. It renders the page once the loader has read the tablet game and shows an
  error with Retry when that read failed.

## Verification

`npm run eslint` and TypeScript check these rules. Beyond the `react`, `react-hooks` and
`jsx-a11y` presets, the local rules in `eslint/conventions.mjs` reject `useLayoutEffect` outside its wrapper, hook return
shapes named `...Return` or declared with `type`, effects in page components, nested ternaries
and visibility props in components, and `@fujiui/react` imports outside `src/shared/ui/`, and `react/no-array-index-key` rejects index
keys outside `src/shared/ui/skeletons/`.
