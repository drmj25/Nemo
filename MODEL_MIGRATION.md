# Nemo API model migration

The OpenAI API retires `gpt-4.1-mini` on 14 January 2027. This change updates the four Responses API requests to `gpt-6-luna` with reasoning effort `none`, and uses the current `web_search` tool for live research. Request limits, approval gates, `store: false`, the D1 schema, existing data and the frontend are unchanged.

## Local regression checks

With Node.js 24 or newer, run:

```sh
node --test tests/model-migration.test.mjs
```

The tests use mocked provider and database responses. They do not call the real OpenAI API or modify D1.

## Before deployment

1. Confirm Cloudflare's active nemo-ai Worker version and compare it with the GitHub base commit. If there are dashboard-only updates, preserve them and adapt this patch before deployment.
2. Test the new version on a separately configured Worker with test-only D1, no scheduled trigger, and appropriate test secrets. Do not run the production configuration against a test database or expose secrets.
3. Verify account access to GPT-6 Luna. From Nemo's usual user interface, test a simple chat, a non-sensitive JPEG, a five-day meal-plan goal with a valid approval-gated plan, the resulting draft, and live research with valid sources. Check existing reports remain readable and note real-world latency and cost.
4. Review and approve the change. Deploy to the existing production Worker only after successful staging tests. No new schema migration is needed; do not recreate D1 or change existing bindings. Confirm the active deployment version and smoke-test the four paths. Keep the prior Worker version available for rollback while its model remains supported; after retirement, rollback to the old model will not restore new AI calls.

Official references:
- https://developers.openai.com/api/docs/deprecations
- https://help.openai.com/en/articles/20001600-migrating-from-gpt-4x-to-gpt-6-luna
- https://developers.openai.com/api/docs/models/gpt-6-luna
- https://developers.openai.com/api/docs/guides/tools-web-search
