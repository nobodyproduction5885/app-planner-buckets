import { useWorkspaceView } from './WorkspaceContext';
import { descendantPlannerIds, taskConnections, targetName } from '../services/workspaceSelectors';

/** Captions resolve from IDs, including the other planner on a destination-side rollup. */
export function TaskWorkspaceLinks({ taskId }: { taskId: string }) {
  const view = useWorkspaceView();
  if (!view?.history) return null;
  const data = view.history.data;
  const task = data.tasks.find((entry) => entry.id === taskId);
  if (!task) return null;
  const connections = taskConnections(data, taskId);
  const incomingToScope = !descendantPlannerIds(data, view.route).has(task.projectId);
  return <div className="task-workspace-links" aria-label="Shared task references">
    {incomingToScope ? <span className="workspace-mention">Shared from @{targetName(data, { kind: 'planner', id: task.projectId })}</span> : null}
    {connections.map(({ link, other, incoming }) => <span key={link.id} className="workspace-mention">
      {incoming ? 'Linked from ' : 'Shared with '}@{targetName(data, other)}
    </span>)}
    <button type="button" className="text-button workspace-link-button" onClick={() => view.openTask(taskId)} aria-label="Manage shared task references">@ Link</button>
  </div>;
}
