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

## Keep personal plans out of Git

The desktop app stores the live planner and recovery files in its local application data folder. The desktop file picker refuses exports inside standard Git checkouts, linked worktrees and bare repositories. Browser saves use browser storage. Browser downloads cannot inspect the destination, so choose a private folder outside Git. Clipboard contents and ordinary JSON exports can include the full text of tasks.

For local development, review the tracked hooks and run `npm run privacy:enable` once per clone before committing. It refuses to replace existing hooks. The pre-commit check scans staged blobs and the worktree for known filenames and recognizable JSON, including renamed plans. Hooks can be bypassed and cannot identify every format. Never add private files or paste them into issues, logs or tests. CI happens after upload.

## Optional desktop backup copies

In Data, expand Backup settings. Local only is the default. To enable extra copies, select a custom folder or the OneDrive option, then choose an existing private folder in the native picker. The OneDrive option is a reminder to pick a locally synchronized folder. Planner does not sign in to OneDrive, discover accounts or check cloud synchronization. Confirm sync independently before relying on a second device.

The app writes a full copy immediately and on the first changed save of each new local day while unlocked. Use Back up now for more recent changes. Allow the copy to finish before closing. Copies are separate files and are never automatically pruned. Keep the small marker file in the selected folder. If the folder disappears or the marker is missing, local saves continue. Choose local only to stop extra copies, then select another folder if necessary. Old copies stay where you put them.

Encryption is selected initially for extra copies. Store the passphrase separately and unlock after restarting. A forgotten passphrase cannot be recovered. The working planner, local automatic recovery files and normal JSON exports are still plain text. Only encrypted extra copies use the portable version 1 envelope with PBKDF2-SHA-256 (600,000 iterations, 16-byte random salt per setup) and AES-256-GCM (fresh 12-byte IV per file). Encrypted JSON including base64 must fit the 64 MiB import limit.

Use Data, Advanced options, Restore from JSON backup to open a copy. For encrypted files enter the passphrase, review the preview and confirm only if you intend to replace the active planner. Practice recovery with a fictional workspace before using important data. A restored workspace does not change the backup destination or copy settings.

## Continuous integration

Pull requests and pushes to main check the source inventory, CI policy, private build configuration, privacy patterns, application tests and production assets. CI runs without signing, publishing or installing the desktop app. Full installed-lifecycle checks require separate Windows acceptance scripts outside this source snapshot.

The private build guard accepts only the reviewed workflow. After reviewing a CI change, update its LF-normalized SHA-256 in `scripts/release/check-release-config.mjs` and run `node --test scripts/security/ci-policy.check.mjs`.

## Check the source

Use Node.js 24.x (CI, recommended 24.18) or 22.x from 22.13, npm, Git and Python 3.10+. From a fresh Git checkout run

```sh
npm ci --ignore-scripts --no-audit --no-fund
python scripts/check-public-source.py
npm run verify:source
```

The public suite runs environment, privacy, dependency pin, runtime network, packaging policy and workflow checks, application tests, TypeScript compilation and production asset verification. The network check examines source code. Binary privacy tests use synthetic samples. Neither check inspects an installed application. On Windows, `scripts/verify.ps1` reinstalls locked dependencies and runs `verify:source`. Run the Python check separately.

## Additional desktop requirements

`security:check`, `verify` and `verify:security` retain the additional acceptance requirements. They intentionally fail without the separate native profile, browser, native inspection, workspace and installed lifecycle inputs under `scripts/acceptance`. The two `acceptance:workspace:*` commands also require those runners. Never substitute a public source pass for these results.

The audit step also needs a complete Git history, Git object checks, npm and Rust advisory data, cargo-audit and Gitleaks. See [validation boundaries](docs/STATUS.md) before evaluating a private desktop build.

## License

[MIT](LICENSE) applies to the original project material. Third-party components retain their own terms.
