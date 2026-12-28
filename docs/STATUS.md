# Planner Buckets · Current scope

Organize tasks across areas, projects, planners and buckets with desktop persistence.

Start with a disposable task list. Test backup and restore in an empty workspace before moving personal plans.

## Validation boundaries

Start with the [source instructions](../README.md) and the [example or implementation](../src/App.desktopStorage.test.tsx). Compare the observed result with the expected behavior before relying on it.

Run `python scripts/check-public-source.py` with Python 3.10 or later for an offline link and inventory check. It does not install dependencies, start a service or validate application behavior.

## Test references

- [`src/App.desktopStorage.test.tsx`](../src/App.desktopStorage.test.tsx)
- [`src/App.integration.test.tsx`](../src/App.integration.test.tsx)
- [`src/QuickAddEnter.integration.test.tsx`](../src/QuickAddEnter.integration.test.tsx)

## Reporting results

Record the commit, operating system, tool versions, exact command and observed output. Distinguish source checks from interactive use, installation and release qualification. Mark checks that require unavailable inputs as unverified.
