// @ts-expect-error Vitest executes this source-contract test in Node, while app code omits Node types.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const baseStylesheet = readFileSync('src/styles.css', 'utf8');
const responsiveStylesheet = readFileSync(
  'src/responsiveLayout.css',
  'utf8',
);
const mainSource = readFileSync('src/main.tsx', 'utf8');
const disclosureSource = readFileSync(
  'src/components/SidebarDisclosure.tsx',
  'utf8',
);
const appSource = readFileSync('src/App.tsx', 'utf8');
const sidepanelSource = readFileSync(
  'src/components/sidepanel/PlannerSidepanel.tsx',
  'utf8',
);

const narrowBaseStart = baseStylesheet.indexOf('@media (max-width: 800px)');
const reducedMotionStart = baseStylesheet.indexOf(
  '@media (prefers-reduced-motion: reduce)',
  narrowBaseStart,
);
const narrowBaseStylesheet = baseStylesheet.slice(
  narrowBaseStart,
  reducedMotionStart,
);

describe('narrow responsive layout contract', () => {
  it('keeps a compact phone identity and readable search above the board', () => {
    expect(responsiveStylesheet).toMatch(/@media \(max-width: 480px\)/);
    expect(responsiveStylesheet).toContain('.app-header .brand-block {');
    expect(responsiveStylesheet).toContain('grid-template-columns: 40px minmax(0, 1fr);');
    expect(responsiveStylesheet).toContain('.app-header .header-search-stack { width: 100%; }');
    expect(responsiveStylesheet).not.toMatch(/\.app-header\s*\{[^}]*display:\s*none/);
  });

  it('loads the responsive shell owner after the base stylesheet', () => {
    const baseImport = mainSource.indexOf("import './styles.css';");
    const responsiveImport = mainSource.indexOf(
      "import './responsiveLayout.css';",
    );

    expect(baseImport).toBeGreaterThanOrEqual(0);
    expect(responsiveImport).toBeGreaterThan(baseImport);
    expect(responsiveStylesheet).toContain('Responsive shell ownership.');
  });

  it('keeps narrow shell/grid/scroll rules out of the base and disclosure component styles', () => {
    expect(narrowBaseStart).toBeGreaterThanOrEqual(0);
    expect(reducedMotionStart).toBeGreaterThan(narrowBaseStart);

    for (const selector of [
      '.workspace-layout {',
      '.board-stage {',
      '.sidepanel {',
      '.sidepanel.open {',
      '.sidepanel.collapsed .panel-card {',
      '.sidepanel-toggle-group {',
      '.board-frame {',
      '.board-stage-toolbar {',
    ]) {
      expect(narrowBaseStylesheet).not.toContain(selector);
    }
    expect(narrowBaseStylesheet).not.toContain('height: auto;');
    expect(disclosureSource).not.toContain('SidebarDisclosure.css');
  });

  it('collapses both sidepanel states into one full-width column at and below 800px', () => {
    expect(responsiveStylesheet).toMatch(/@media \(max-width: 800px\)/);
    expect(responsiveStylesheet).toContain(
      '.workspace-layout.sidepanel-open .board-stage,',
    );
    expect(responsiveStylesheet).toContain(
      '.workspace-layout.sidepanel-closed .board-stage {',
    );
    expect(responsiveStylesheet).toMatch(
      /grid-template-columns:\s*minmax\(0,\s*1fr\);/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.board-stage-toolbar,[\s\S]*?\.sidepanel,[\s\S]*?\.board-frame\s*\{[\s\S]*?grid-column:\s*1;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/,
    );
    expect(responsiveStylesheet).not.toContain('!important');
  });

  it('owns narrow page scrolling and both sidepanel state overrides', () => {
    expect(responsiveStylesheet).toMatch(
      /body\s*\{[\s\S]*?overflow:\s*auto;/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.workspace-layout\s+\.sidepanel\.open,[\s\S]*?\.workspace-layout\s+\.sidepanel\.collapsed\s*\{[\s\S]*?gap:\s*10px;[\s\S]*?padding-right:\s*0;/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.workspace-layout\s+\.sidepanel\.open\s*\{[\s\S]*?max-height:\s*none;[\s\S]*?overflow:\s*visible;/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.workspace-layout\s+\.sidepanel\.collapsed\s*>\s*:not\(\.sidepanel-toggle-group\)\s*\{\s*display:\s*none;/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.sidepanel-toggle-group\s*\{\s*display:\s*flex;\s*width:\s*100%;/,
    );
    expect(responsiveStylesheet).toMatch(
      /\.sidepanel-toggle\s*\{\s*width:\s*100%;\s*min-height:\s*44px;/,
    );
  });

  it('keeps narrow controls keyboard-reachable and disables accidental hover collapse', () => {
    expect(sidepanelSource).toContain('aria-expanded={isSidepanelOpen}');
    expect(appSource).toContain("window.matchMedia?.('(max-width: 800px)').matches ?? false");
    expect(appSource).toContain('isSidepanelLocked || narrowSidepanelUsesExplicitToggle()');
    expect(responsiveStylesheet).toMatch(
      /\.sidepanel-lock-toggle\s*\{\s*display:\s*none;/,
    );
  });

  it('preserves the cross-breakpoint sidepanel child no-shrink invariant', () => {
    expect(baseStylesheet).toMatch(
      /\.sidepanel\s*>\s*\*\s*\{[\s\S]*?flex:\s*0\s+0\s+auto;[\s\S]*?\}/,
    );
  });
});
