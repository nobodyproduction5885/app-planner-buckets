import { useId, useState, type ReactNode, type Ref } from 'react';
import { useWorkspaceView } from '../workspace/WorkspaceContext';

interface SidebarDisclosureProps {
  title: string;
  meta?: ReactNode;
  className?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

export function SidebarDisclosure({ title, meta, className = '', buttonRef, children }: SidebarDisclosureProps) {
  const workspace = useWorkspaceView();
  const generatedId = useId().replace(/:/g, '');
  const buttonId = `sidebar-disclosure-${generatedId}-button`;
  const regionId = `sidebar-disclosure-${generatedId}-region`;
  const isPlannerNavigation = Boolean(workspace) && title === 'Projects';
  const displayTitle = isPlannerNavigation ? 'Planners' : title;
  const [expanded, setExpanded] = useState(isPlannerNavigation);

  return (
    <section className={`panel-card sidebar-disclosure${className ? ` ${className}` : ''}`}>
      <button ref={buttonRef} id={buttonId} type="button" className="sidebar-disclosure-toggle"
        aria-expanded={expanded} aria-controls={regionId} onClick={() => setExpanded((current) => !current)}>
        <span className="sidebar-disclosure-chevron" aria-hidden="true">▸</span>
        <span className="sidebar-disclosure-title">{displayTitle}</span>
        {meta ? <span className="toolbar-meta">{meta}</span> : null}
      </button>
      <div id={regionId} className="sidebar-disclosure-region" role="region" aria-label={displayTitle}
        aria-labelledby={buttonId} hidden={!expanded}>
        {children}
      </div>
    </section>
  );
}
