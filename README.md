# Planner Buckets

**Application** · Source under review

Organize tasks across areas, projects, planners and buckets with desktop persistence.

[Current scope](docs/STATUS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## Try a small example

Start with [`src/App.desktopStorage.test.tsx`](src/App.desktopStorage.test.tsx).

Create a task in a spare bucket. Move it, restart the test workspace and verify it appears once. Test restoration before trusting a backup with personal plans.

## Scope and data

Start with a disposable task list. Test backup and restore in an empty workspace before moving personal plans.

Use fictional inputs in a separate workspace. Keep credentials, personal data, exports and backups outside the checkout.

## Continuous integration

Pull requests and pushes to main check the source inventory, CI policy, private build configuration, privacy patterns, application tests and production assets. CI runs without signing, publishing or installing the desktop app. Full installed-lifecycle checks require separate Windows acceptance scripts outside this source snapshot.

The private build guard accepts only the reviewed workflow. After reviewing a CI change, update its LF-normalized SHA-256 in `scripts/release/check-release-config.mjs` and run `node --test scripts/security/ci-policy.check.mjs`.

## Check the source

Use Node 24.18 or a compatible later 24.x release and npm. See [package scripts](package.json) for the full command list. Start in a clean checkout at the repository root.

```sh
npm ci --ignore-scripts
npm run build
```

After installation, use `npm run privacy:check`, `npm test` and the build command above for the checks available here. The wider `security:check` suite references absent privacy and workspace fixtures, which also affects `verify` and `verify:security`. Complete those checks separately before relying on a packaged desktop build.

These checks cover selected components. See [validation boundaries](docs/STATUS.md) before using the results to assess a release.

## License

[MIT](LICENSE) applies to the original project material. Third-party components retain their own terms.
