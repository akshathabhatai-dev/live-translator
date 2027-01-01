---
name: run-and-test
description: Docker commands to start, test, lint and debug Live Translator. Use whenever running, testing or checking anything in this project.
---

# Run and test

Run nothing directly on the host. Tests use a fake OpenRouter, so they cost nothing.

| Task | Command |
|---|---|
| Start | `docker compose up -d --build --wait web` |
| API tests | `docker compose run --rm --build api-test pytest` |
| UI tests | `docker compose run --rm --build ui-test npm test` |
| API lint and types | `docker compose run --rm --build api-test sh -c "ruff check . && ruff format --check . && mypy app"` |
| UI lint, format and types | `docker compose run --rm --build ui-test npm run check` |
| Rebuild the page used by browser tests | `docker compose up -d --build --wait web-fake` |
| Browser tests (after the rebuild) | `docker compose run --rm --build e2e` |
| Accessibility and speed (after the rebuild) | `docker compose run --rm site-checks /` |
| Audit packages | `docker compose run --rm api-test pip-audit` and `docker compose run --rm ui-test npm audit` |
| Logs | `docker compose logs --tail=50 web` |
| Stop | `docker compose --profile test down` |

Run `site-checks` by itself: other load lowers the score.

If it fails:
- Buttons are greyed out: `OPENROUTER_API_KEY` is missing from `.env`. Add it, then run Start again.
- Browser tests show an old page: run the rebuild command first.
