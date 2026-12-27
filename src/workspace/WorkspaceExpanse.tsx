import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { WorkspaceRoute } from '../types/workspace';
import type { WorkspaceConnection } from '../services/workspaceSelectors';
import { descendantPlannerIds, routeName, tasksForRoute, visibleConnections, workspaceChildren } from '../services/workspaceSelectors';
import { defaultProjectColor, readProjectColor } from '../services/projectAppearance';
import { useWorkspaceView } from './WorkspaceContext';
import { WorkspaceDialog } from './WorkspaceDialog';
import { levelLabel, RollupContents, TaskRollupRow } from './WorkspaceOverview';
import { WorkspaceCreateControls, WorkspaceScopeSettings, WorkspaceAssignExisting } from './WorkspaceForms';

type Point = { x: number; y: number };
interface MeasuredLine { key: string; start: Point; end: Point; vertical: boolean }

function ConnectionCanvas({ connections, nodeSignature, children }: {
  connections: WorkspaceConnection[]; nodeSignature: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<{ width: number; height: number; lines: MeasuredLine[] }>({ width: 1, height: 1, lines: [] });
  const signature = connections.map((line) => `${line.key}:${line.from}:${line.to}`).join('|');
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let pending: number | null = null;
    const measure = () => {
      pending = null;
      const outer = root.getBoundingClientRect();
      const nodes = new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-workspace-node]')).map((node) => [node.dataset.workspaceNode ?? '', node.getBoundingClientRect()]));
      const lines: MeasuredLine[] = [];
      for (const connection of connections) {
        const from = nodes.get(connection.from); const to = nodes.get(connection.to);
        if (!from || !to) continue;
        const vertical = Math.abs(from.left - to.left) < 8;
        const forward = vertical ? to.top >= from.top : to.left >= from.left;
        lines.push({ key: connection.key, vertical,
          start: vertical
            ? { x: from.left - outer.left + from.width / 2, y: (forward ? from.bottom : from.top) - outer.top }
            : { x: (forward ? from.right : from.left) - outer.left, y: from.top - outer.top + Math.min(40, from.height / 2) },
          end: vertical
            ? { x: to.left - outer.left + to.width / 2, y: (forward ? to.top : to.bottom) - outer.top }
            : { x: (forward ? to.left : to.right) - outer.left, y: to.top - outer.top + Math.min(40, to.height / 2) },
        });
      }
      // clientHeight excludes the prior absolute SVG's scroll overflow, allowing shrink as well as growth.
      const next = { width: Math.max(1, root.clientWidth), height: Math.max(1, root.clientHeight), lines };
      setGeometry((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    const schedule = () => { if (pending === null) pending = requestAnimationFrame(measure); };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    observer?.observe(root);
    root.querySelectorAll('[data-workspace-node]').forEach((node) => observer?.observe(node));
    window.addEventListener('resize', schedule); root.addEventListener('toggle', schedule, true); schedule();
    return () => {
      if (pending !== null) cancelAnimationFrame(pending);
      observer?.disconnect(); window.removeEventListener('resize', schedule); root.removeEventListener('toggle', schedule, true);
    };
  }, [signature, nodeSignature]);
  return <div ref={ref} className="workspace-expanse-canvas">
    <svg className="workspace-connection-layer" width={geometry.width} height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`} aria-hidden="true" focusable="false">
      {geometry.lines.map((line) => {
        const clampX = (x: number) => Math.max(0, Math.min(geometry.width, x));
        const middleY = (line.start.y + line.end.y) / 2;
        const bend = Math.max(24, Math.abs(line.end.x - line.start.x) / 2);
        const direction = line.end.x >= line.start.x ? 1 : -1;
        const controls = line.vertical
          ? `${line.start.x} ${middleY}, ${line.end.x} ${middleY}`
          : `${clampX(line.start.x + bend * direction)} ${line.start.y}, ${clampX(line.end.x - bend * direction)} ${line.end.y}`;
        return <path key={line.key} d={`M ${line.start.x} ${line.start.y} C ${controls}, ${line.end.x} ${line.end.y}`} />;
      })}
    </svg>{children}
  </div>;
}

function ExpanseBody() {
  const view = useWorkspaceView();
  const [limit, setLimit] = useState(48);
  const [showCompleted, setShowCompleted] = useState(false);
  const data = view?.history?.data;
  const route = view?.route ?? { kind: 'all' as const };
  const routeId = 'id' in route ? route.id : '';
  const children = useMemo(() => {
    if (!data) return [];
    if (route.kind === 'planner' && showCompleted) return tasksForRoute(data, route, false).map((task) => ({ key: `task:${task.id}`, kind: 'task' as const, id: task.id, name: task.title }));
    return workspaceChildren(data, route);
  }, [data, route.kind, routeId, showCompleted]);
  const visible = children.slice(0, limit);
  const nodeSignature = visible.map((child) => child.key).join('|');
  const connections = useMemo(() => data ? visibleConnections(data, visible) : [], [data, nodeSignature]);
  if (!view?.history || !data) return null;
  const descendantIds = descendantPlannerIds(data, route);
  const sharedOnly = route.kind === 'planner' ? [] : tasksForRoute(data, route).filter((task) => !descendantIds.has(task.projectId));
  return <div className="workspace-expanse-body">
    <p className="workspace-helper">{children.length} {route.kind === 'planner' ? 'tasks' : 'child boards'} at this level. Lines connect visible shared-task endpoints, not parentage. Off-level connections remain named on task references.</p>
    <div className="workspace-management"><WorkspaceCreateControls /><WorkspaceAssignExisting /><WorkspaceScopeSettings /></div>
    {route.kind === 'planner' ? <label className="workspace-inline-toggle"><input type="checkbox" checked={showCompleted} onChange={(event) => setShowCompleted(event.target.checked)} />Include completed tasks</label> : null}
    <ConnectionCanvas connections={connections} nodeSignature={nodeSignature}><div className="workspace-expanse-grid">
      {visible.map((child) => {
        if (child.kind === 'task') {
          const task = data.tasks.find((entry) => entry.id === child.id);
          return task ? <div key={child.key} className="workspace-expanse-task" data-workspace-node={child.key} data-completed={task.completed}><TaskRollupRow task={task} /></div> : null;
        }
        const childRoute: WorkspaceRoute = { kind: child.kind, id: child.id };
        return <article key={child.key} className="workspace-expanse-card" data-workspace-node={child.key} data-project-color={readProjectColor(child.id) ?? defaultProjectColor(child.id)}>
          <header><small>{levelLabel(child.kind)}</small><button type="button" className="workspace-node-title" onClick={() => view.navigate(childRoute)}>{child.name}</button><span>{tasksForRoute(data, childRoute).length} open tasks</span></header>
          <RollupContents route={childRoute} />
          <button type="button" className="secondary-button" onClick={() => view.navigate(childRoute)}>Open {levelLabel(child.kind).toLowerCase()}</button>
        </article>;
      })}
    </div></ConnectionCanvas>
    {!children.length ? <p className="workspace-empty">No items at this level yet. Create one above or return to the parent level.</p> : null}
    {limit < children.length ? <button type="button" className="secondary-button" onClick={() => setLimit((count) => count + 48)}>Show more ({children.length - limit} remaining)</button> : null}
    {sharedOnly.length ? <details className="workspace-external-links"><summary>Shared from outside this level ({sharedOnly.length})</summary>{sharedOnly.map((task) => <TaskRollupRow key={task.id} task={task} />)}</details> : null}
    <details className="workspace-connection-list" open={connections.length > 0}>
      <summary>Connections between visible cards ({connections.length})</summary>
      {connections.length ? <ul>{connections.map((line) => <li key={line.key}>{line.label}</li>)}</ul>
        : <p className="workspace-helper">No open shared-task links connect two different visible cards at this level.</p>}
    </details>
  </div>;
}
export function WorkspaceExpanse({ open, onClose }: { open: boolean; onClose: () => void }) {
  const view = useWorkspaceView(); const route = view?.route;
  const key = route?.kind === 'all' ? 'all' : route && 'id' in route ? `${route.kind}:${route.id}` : 'loading';
  const name = view?.history && route ? routeName(view.history.data, route) : 'Workspace';
  return <WorkspaceDialog open={open} title={`${name} — expanded grid`} className="workspace-expanse" onClose={onClose}>{open ? <ExpanseBody key={key} /> : null}</WorkspaceDialog>;
}
