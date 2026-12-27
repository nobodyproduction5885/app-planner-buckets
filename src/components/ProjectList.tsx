import type { ComponentProps } from 'react';
import { ProjectList as ProjectListControls } from './ProjectListControls';
import { useWorkspaceSelectionBridge, useWorkspaceView } from '../workspace/WorkspaceContext';
import { parentRoute } from '../services/workspaceSelectors';

type Props = ComponentProps<typeof ProjectListControls>;

/** Stable adapter from the existing App selection owner to hierarchy navigation. */
export function ProjectList(props: Props) {
  const active = props.projects.find((project) => project.id === props.activeProjectId) ?? props.projects[0];
  useWorkspaceSelectionBridge(active?.id ?? '', props.onSelectProject);
  const workspace = useWorkspaceView();
  return (
    <div className="planner-navigation-panel">
      {workspace ? <p className="section-helper planner-level-caption">Planner boards contain buckets and tasks. Group planners into higher-level projects from the workspace bar.</p> : null}
      <ProjectListControls {...props} />
      {workspace?.history && active ? (
        <div className="planner-hierarchy-shortcuts">
          <button type="button" className="secondary-button" onClick={() => workspace.navigate(parentRoute(workspace.history!.data, { kind: 'planner', id: active.id }))}>Up to project view</button>
          <button type="button" className="secondary-button" onClick={workspace.expand}>Expand planner grid</button>
        </div>
      ) : null}
    </div>
  );
}
