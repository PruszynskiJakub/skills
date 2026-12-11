---
name: component-catalog
description: Builds or updates a project's single dev-only reference page showing every UI component and its states, plus the token scale, so screens reuse components. Use for a Storybook-like page, style guide or component gallery. Not for auditing a design system; use design:design-system.
---

# Component catalog

Without one page that shows every component, agents build near-duplicate buttons and cards on each screen. Invoking this skill authorises creating the catalog page, one dev-only route or screen entry, and one line in `AGENTS.md`. It does not authorise touching existing components, their styles or screens: "go ahead" or "no need to ask" does not either. Only a yes to a specific proposed change does.

## 1. Inventory first

Detect the stack, the component folder, the token source (CSS variables, theme file, Tailwind config) and any existing catalog. If one exists, update it; never add a second. List every component with its real props and states from the source, not guessed ones. Report near-duplicates (same job, different file or hardcoded styles) and ask before consolidating.

## 2. Build the page

Use the project's own stack and no new dependency; Storybook only if the project already has it. Put it where the project keeps screens, as one route (web) or one screen (React Native), in its own folder so removing it is one delete. Only if the project has no UI code at all, use one static HTML file with the same sections.

Sections, in order:

1. **Tokens**: colours, type scale, spacing, radii, rendered from the real token source.
2. **Components**: per component, its name, import path, props, and every state that exists (default, hover or pressed, focus, disabled, loading, error, empty). Use the component itself, never a copy.
3. **In context**: one or two real compositions, such as a form or a list row, so spacing between components is visible.

Rules that decide whether it stays useful:

- **Dev-only.** Gate the route on a flag the bundler replaces at build time (`import.meta.env.DEV`, `__DEV__`, Angular's `ngDevMode`), and load the page lazily, so the production bundle drops it. A runtime check such as `isDevMode()` does not remove it. Say so if the project can't gate it.
- **Needs no backend or login.** Find what the app shell waits for before it renders a route (permissions, user, config fetched from an API). If the catalog sits behind it, add the smallest dev-only bypass so the page renders without it, and report that edit as the one change to existing code.
- **Cannot drift silently.** Where the bundler allows it, build the component list from the folder (`import.meta.glob`, `require.context`), not a hand-kept array. Otherwise (Angular, for one) add a test that fails when an exported component has no entry, listing any deliberate exclusions with a reason. Demo states are still written by hand; keep them in one registry file.
- **Existing rules win.** If the project documents a design system or UI conventions, they are the source of truth: render from them and link to them, never restate or restyle. Lint, i18n and test rules apply to the catalog code too; report warnings you could not avoid.
- **Theme switch** if the project has more than one theme, using the app's own switch (service, class or attribute on the root element), not a wrapper of your own; check that colours actually change. On mobile, show the narrowest supported width.
- A duplicate, or a component that renders unstyled or broken, is a finding to report and show as it is. Do not delete, merge, restyle or add CSS for it; offer that as a follow-up.

## 3. Make agents use it

Write the exact URL as the router serves it (hash routing puts it after `#`), and compare it with what the browser really opens. Add to `AGENTS.md` (or the file `CLAUDE.md` points at): "Before creating a UI component, check the component catalog at `<path or route>`. Reuse or extend what is there. Every new or changed component gets its entry and states there in the same change."

## 4. Verify

Run the production build and confirm the catalog chunk and a catalog string are absent. Start the app with no backend running and open the page (headless Playwright if installed, else a browser tool): it loads and every entry renders without console errors. Report what you ran, and what you couldn't.
