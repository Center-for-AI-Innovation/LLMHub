# Repository Guidelines

## Project Structure & Module Organization
- `app/`: Next.js app routes, layouts, and server route handlers (`app/api/**/route.ts`).
- `components/`: UI components (`components/ui`) and feature components.
- `hooks/`: React Query hooks (for models, deployments, chat).
- `lib/`: shared logic (`lib/db`, `lib/ai`, `lib/models`, `lib/security`).
- `public/`, `docs/`, and Drizzle migrations under `lib/db/migrations/`.

## Build, Test, and Development Commands
- `pnpm dev`: run local dev server.
- `pnpm build`: run DB migration script + production build.
- `pnpm start`: run production server.
- `pnpm lint`: ESLint (flat config, `eslint.config.mjs`).
- `pnpm lint:fix`: ESLint with `--fix` (used by the pre-commit hook).
- `pnpm format`: format with Biome.
- `pnpm test`: run the Vitest unit suite (`tests/unit/`).
- `pnpm db:migrate`: apply Drizzle DB migrations.

## Coding Style & Naming Conventions
- TypeScript + React function components; 2-space indentation.
- Tanstack React query + mutation hooks are used for data fetching and caching. No use of useEffect/useState/useSWR unless absolutely necessary.
- Hooks use `useXxx` naming in `hooks/`.
- API routes use Next conventions (`app/api/.../route.ts`).
- File names should be in kebab-case.
- Prefer concise, typed interfaces for API payloads and hook returns.

## UI Components Conventions
- Components are styled with Shadcn UI.
- Components are styled with Tailwind CSS.
- Components are responsive and accessible.
- Components are reusable and composable.
- Components are documented with JSDoc.
- Design for both light/dark mode.
- Use existing brand colors and typography.

## Accessibility (WCAG 2.1 AA)
All UI must be WCAG 2.1 AA compliant. This is not optional.
Compliance is tested, and the tests must pass: `pnpm lint` (jsx-a11y rules are errors), `pnpm test:a11y` (Playwright + axe on every page; needs a migrated database) and `pnpm test:contrast` (runs in CI). Add new pages and dialogs to the a11y suite in `tests/a11y/`.
When writing or modifying components:

- ARIA labels: Every interactive element needs an accessible name. Icon-only buttons (close, menu, back, info) require `aria-label` or `<span className="sr-only">`. Never rely on `title` alone.
- Form labels: Every `<input>`, `<select>` and `<textarea>` needs an associated label: shadcn `<Label htmlFor>` with a matching `id`, or `<FormLabel>` inside `<FormItem>`. Use `className="sr-only"` if the label should not be visible. Placeholder text is not a label.
- Dialogs: Use the shadcn `Dialog`/`AlertDialog`/`Sheet` components, and always render a `DialogTitle` (wrap it in `sr-only` if it should be hidden), so the dialog is labelled. Close buttons need an accessible name ("Close").
- Dynamic content: Use `aria-live="polite"` (or `role="log"`) for areas updated without a page load (chat messages, status results). For error and success feedback use the `toast` from `@/lib/toast`, not `sonner` directly, or `role="alert"` for inline errors.
- Keyboard access: Put click handlers on a native `<button>` or `<a>`/`<Link>`. If that is impossible, the element needs `tabIndex={0}`, a role, and an `onKeyDown` handler for Enter and Space. Anything shown on hover must also show on `:focus-visible` (`group-focus-within:`).
- Colour contrast: Normal text needs 4.5:1, large text and UI components 3:1, in both light and dark mode, including text over gradients. Use the theme colour tokens; check any new colour with a contrast checker.
- Headings: Each page has one `<h1>` and headings do not skip levels (h1 → h2 → h3). Every page sets a unique `title` in its metadata.
- Tables: Data tables need a `<caption>` (`sr-only` if needed). Empty header cells for action columns need `<span className="sr-only">Actions</span>`.
- Emoji and icons as content: Wrap meaningful emoji in `<span role="img" aria-label="description">`; give decorative icons `aria-hidden="true"`.
- Skip navigation: `app/layout.tsx` renders a "Skip to main content" link to `#main-content`. Do not remove it, and keep that `id` on each layout's `<main>`.
- Timed content: Auto-dismissing content must be at least 20 seconds and pause on hover and focus (WCAG 2.2.1). Error toasts from `@/lib/toast` stay until dismissed.
- Overflow: Never use `overflow-hidden` on scrollable content containers; use `overflow-auto` so content is not clipped at 200% zoom or 320px width.
- Focus management: After content changes without a page load (loading data, deleting items, closing a dialog), move focus to a logical target such as an input or the next action button.
- Active/selected state: Never convey state by colour alone. Combine it with a border, icon or weight, and `aria-selected`, `aria-current` or `aria-pressed`.
- Motion: Respect `prefers-reduced-motion`. `app/globals.css` and `<MotionConfig reducedMotion="user">` in `components/providers.tsx` handle CSS and framer-motion; JS-driven scrolling or animation must check it too (see `lib/utils.ts`).

## Testing Guidelines
- `pnpm test`: run the Vitest unit suite (`tests/unit/`, `*.test.ts`).
- Additional quality gates: `pnpm lint` and `pnpm build`.
- For risky logic (deployment routing/status), add focused assertions/tests when introducing new helpers.

## Commit & Pull Request Guidelines
- Use conventional commit prefixes: `feat:`, `fix:`, `chore:`, `refactor:`, `test:`.
- Keep commits small and single-purpose.
- PRs should include: summary, changed paths, validation steps, and screenshots for UI updates.

## Security & Configuration Tips
- Never commit secrets; use `.env.local` and .env.example.
- Keep local/mock APIs namespaced under test routes (for example `app/api/local/...`) and keep core deployment routes production-safe.
