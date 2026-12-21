# Contributing to LLMHub

Thanks for helping. This file covers what a pull request needs. To set up a
development environment, see the [README](README.md#local-development).

## Before you open a pull request

1. **Update `CHANGELOG.md`.** Add an entry under `[Unreleased]`, in the
   `Added`, `Changed` or `Fixed` section, and link the issue or PR. CI fails
   any PR that doesn't touch `CHANGELOG.md`.
2. **Run the checks for what you changed** (below). CI runs the same ones.
3. **Format with the versions CI uses.** CI pins `black==26.5.1`,
   `isort==8.0.1` and `flake8==7.3.0`; a newer `black` can format differently
   and fail the check. The [pre-commit hooks](README.md#linting--pre-commit)
   run the same tools on `git commit`.
4. **Add testing notes and how-to-test steps to the description.** See
   [below](#testing-notes).

## Checks

Backend, from `backend/`:

```sh
black --check .
isort --check-only --profile black --line-length 88 .
flake8 --config=.flake8 .
pytest
```

Frontend, from `frontend/`:

```sh
pnpm lint            # includes jsx-a11y rules, as errors
pnpm test            # vitest unit tests
pnpm test:a11y       # Playwright + axe accessibility suite (see below)
pnpm test:contrast   # only the contrast checks (no database needed; CI runs this)
```

The accessibility suite (`tests/a11y`, `tests/contrast`) builds and starts the
production app on port 3100, signs in a test account
(`a11y-test@example.test`, created on first run), and scans every route with
axe (WCAG 2.1 A/AA) in light and dark mode, including open dialogs, menus,
toasts and the expanded sidebar. It also checks the skip link, the iPhone 13
and 320×640 layouts, text spacing and reflow. API responses are mocked, so it
needs no backend, but it does need:

- a migrated Postgres database in `POSTGRES_URL` (`pnpm db:migrate`); use a
  throwaway one, since it creates the test account there;
- email/password sign-in, so leave `CILOGON_CLIENT_ID` empty;
- browsers: `npx playwright install chromium webkit`, or set
  `PLAYWRIGHT_CHANNEL=chrome` to use installed Google Chrome and
  `A11Y_IPHONE_CHROMIUM=1` to run the iPhone project without WebKit.

Set `PLAYWRIGHT_BASE_URL` to test a server you already started instead.

CI runs only `pnpm test:contrast`, which needs no database; run the full
suite locally before changing the UI.

axe cannot decide contrast for text over gradients or images, so the suite
measures it itself (`tests/a11y/gradient-contrast.ts`): it hides all text,
screenshots what is behind the element's text, and fails if the worst pixel is
below 4.5:1 (3:1 for large text). The few results it still cannot settle
(overlapping elements, very short text such as line numbers) are logged and
attached to the report; set `A11Y_STRICT_CONTRAST=1` to fail on those too.

`pnpm build` also works as a type check, but it runs the database migrations
first, so it needs a database.

Docs, from the repository root:

```sh
uv sync --group docs
uv run mkdocs build --strict
```

## What CI runs

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pull requests
to `main` and on pushes to `main`. Jobs only run when their part of the repo
changed:

| Job | Runs when | What it does |
|---|---|---|
| `backend` | `backend/**` changed | black, isort, flake8 and pytest |
| `frontend` | `frontend/**` changed | `pnpm lint` and `pnpm test` |
| `contrast` | `frontend/**` changed | `pnpm test:contrast` against a production build |
| `changelog` | every pull request | Fails unless `CHANGELOG.md` changed |

Two other workflows:

- [`docs.yml`](.github/workflows/docs.yml) builds the docs site with
  `mkdocs build --strict` on pull requests that touch the docs, and publishes
  it to GitHub Pages on pushes to `main`. Broken links and anchors fail the
  build.
- [`hf-models-check.yml`](.github/workflows/hf-models-check.yml) checks that
  every model in the catalog still resolves on Hugging Face, on catalog
  changes and weekly.

## Tests

- Backend tests are in `backend/tests/` (pytest).
- Frontend unit tests are in `frontend/tests/unit/` (vitest, with jsdom for
  components). Contrast tests use Playwright and axe.
- When you change behavior a user can see, add or extend a test for it.
  `frontend/tests/unit/chat-model-selection.test.ts` and
  `chat-page-model-selection.test.tsx` are good examples: they test behavior
  and mock at module boundaries.
- When you mock an external library or service, build the mock from its real
  schema or a recorded response, not from what the code assumes. Tests fed
  hand-made shapes have let real bugs through.

## Testing notes

Every pull request description has a **Testing** section, so reviewers know
what was actually exercised before they approve:

- **Automated:** what passes (backend and frontend suites, linters), and what
  the new tests prove.
- **Live:** where you ran it (local stack, staging, dev; Delta or DeltaAI;
  direct or impersonate mode), which commit, and the cases you tried, with
  Slurm job IDs and results. Changes to launches, jobs, permissions or
  anything the cluster runs need a live run, not just unit tests.
- **Not covered:** what you didn't test, or only tested with mocks. Say so
  plainly; it tells reviewers where to look.

If the branch changes after review, for example when it's merged with
`main` again, update the section to say what was re-tested on which commit.

For anything bigger than a small fix, also add a **How to test** section:
steps a reviewer can follow to check the change themselves. Give the commands
to run, how to deploy the branch (for example to a staging stack), the cases
to try, and what each should show. Reading a large diff is a poor way to work
out how to exercise it, and the author knows best which cases matter.

## Docs

The user docs are a Material for MkDocs site in `docs/`, published at
<https://center-for-ai-innovation.github.io/LLMHub/>. Preview your changes
with `uv run mkdocs serve`.

The site is for people *using* LLMHub. Setup and operations guides stay in
the READMEs next to the code (`infra/delta/README.md`,
`devops/magic_castle/DEPLOYMENT_GUIDE.md` and others), and the site links
to them. Don't copy them into `docs/`.
