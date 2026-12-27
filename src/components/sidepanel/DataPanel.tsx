import { DataPanel as DataPanelControls, type DataPanelProps } from './DataPanelControls';
import { useWorkspaceView } from '../../workspace/WorkspaceContext';

export * from './DataPanelControls';

/** Make the full-backup versus one-planner exchange boundary visible before export. */
export function DataPanel(props: DataPanelProps) {
  const workspace = useWorkspaceView()?.history?.data.workspace;
  return <>
    {workspace ? <p className="workspace-backup-notice" role="note">
      All data includes Areas, higher-level Projects and shared references. Scoped project/bucket exports transfer one planner only, without cross-workspace grouping or references. Use Restore from an All-data backup to restore the whole workspace. Older builds do not understand this extension.
    </p> : null}
    <DataPanelControls {...props} />
  </>;
}
