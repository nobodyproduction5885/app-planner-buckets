import { desktopUpdaterAvailable } from '../../services/desktopUpdater';
import { DesktopUpdateCard as ControlledUpdateCard, type DesktopUpdateCardProps } from './DesktopUpdateCardControlled';
export type { DesktopUpdateCardProps } from './DesktopUpdateCardControlled';

/** Permanent-private builds do not offer a network update action that can never succeed. */
export function DesktopUpdateCard(props: DesktopUpdateCardProps) {
  const runtimeAvailable = props.runtimeAvailable ?? desktopUpdaterAvailable();
  if (!runtimeAvailable) return null;
  // Keep the explicitly injected client contract separate from normal private-app UI.
  if (props.checkForUpdate || props.installUpdate) return <ControlledUpdateCard {...props} runtimeAvailable={runtimeAvailable} />;
  return <section className="desktop-update-card" aria-label="Desktop updates">
    <div className="desktop-update-head"><strong>Private desktop build</strong></div>
    <p className="desktop-update-message">Automatic updates are disabled. Install a separately verified local build to update this application.</p>
  </section>;
}
