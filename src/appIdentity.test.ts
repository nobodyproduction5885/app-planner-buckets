// @ts-expect-error Vitest executes this source-contract test in Node, while app code omits Node types.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const packageMetadata = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string;
};
const versionSource = readFileSync('src/appVersion.ts', 'utf8');
const sidepanelSource = readFileSync(
  'src/components/sidepanel/PlannerSidepanel.tsx',
  'utf8',
);
const styles = readFileSync('src/styles.css', 'utf8');

describe('application identity and sidepanel scroll contract', () => {
  it('derives the visible application version from package metadata', () => {
    expect(packageMetadata.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(versionSource).toContain("import packageMetadata from '../package.json';");
    expect(versionSource).toContain(
      'export const APP_VERSION = packageMetadata.version;',
    );
    expect(sidepanelSource).toContain('Planner Buckets version ${APP_VERSION}');
    expect(sidepanelSource).toContain(
      '<span className="sidepanel-version-value">v{APP_VERSION}</span>',
    );
  });

  it('keeps direct sidepanel children non-shrinking inside the panel scroll surface', () => {
    expect(styles).toMatch(
      /\.sidepanel\s*\{[\s\S]*?overflow:\s*auto;[\s\S]*?\}/,
    );
    expect(styles).toMatch(
      /\.sidepanel\s*>\s*\*\s*\{[\s\S]*?flex:\s*0\s+0\s+auto;[\s\S]*?\}/,
    );
    expect(styles).toMatch(
      /\.sidepanel\.collapsed\s+\.sidepanel-version\s*\{[\s\S]*?display:\s*none;[\s\S]*?\}/,
    );
  });
});
