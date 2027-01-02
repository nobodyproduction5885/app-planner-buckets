import { useState, useSyncExternalStore } from 'react';
import { getPlannerStorageRuntimeTarget } from '../../storage/plannerStorageBridge';
import { extraBackup } from '../../services/extraBackup';
import { backupKey, openBackup, type Envelope } from '../../services/backupEncryption';
import { WorkspaceDialog } from '../../workspace/WorkspaceDialog';

export function BackupSettings() {
  const { config, isBusy, isLocked, error } = useSyncExternalStore(extraBackup.subscribe, extraBackup.snapshot);
  const [isEncrypted, setEncrypted] = useState(true);
  const [isOneDrive, setOneDrive] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const target = getPlannerStorageRuntimeTarget();
  if (target?.mode !== 'desktop-file') return null;
  const clear = () => { setPassword(''); setRepeat(''); };
  const canChoose = !isEncrypted || (password.trim().length >= 12 && password === repeat);
  const mode = !config ? 'Local only' : config.oneDrive ? 'Local + OneDrive folder' : 'Local + custom folder';
  return <details className="backup-settings" onToggle={event => { if (!event.currentTarget.open) clear(); }}>
    <summary>Backup settings · {mode}{isLocked ? ' · Locked' : ''}{error ? ' · Check settings' : ''}</summary>
    <p>Your working planner stays on this computer. Extra copies include all planners and notes.</p>
    {!target.getStatus().writable ? <p>Open the writable window to manage copies.</p> :
      <fieldset disabled={isBusy}>
        <legend>Additional copies</legend>
        {config && <>
          <p>{config.proof ? 'Encrypted' : 'Plain JSON'} · {config.last ? 'Last local copy ' + config.last : 'No verified copy yet'}</p>
          <p>Copies are kept until you remove them. Back up now before switching devices.</p>
          {isLocked ? <>
            <p>Automatic copies are paused. Unlock once per app session.</p>
            <label>Backup passphrase<input type="password" autoComplete="off" value={password}
              onChange={event => setPassword(event.target.value)} /></label>
            <button type="button" className="primary-button" disabled={!password}
              onClick={() => { void extraBackup.unlock(password); clear(); }}>Unlock backups</button>
          </> : <button type="button" className="primary-button" onClick={() => { void extraBackup.copy(); }}>Back up now</button>}
        </>}
        {!config && <>
          <label>Destination<select value={isOneDrive ? 'cloud' : 'folder'} onChange={event => setOneDrive(event.target.value === 'cloud')}>
            <option value="folder">Custom backup folder</option>
            <option value="cloud">OneDrive folder</option>
          </select></label>
          <p>{isOneDrive ? 'Select a private folder inside your locally synced OneDrive. Check sync in OneDrive separately.' :
            'Select an existing private folder outside Git. A disconnected drive pauses extra copies.'}</p>
          <label className="backup-toggle"><input type="checkbox" checked={isEncrypted}
            onChange={event => { clear(); setEncrypted(event.target.checked); }} /> Encrypt extra copies</label>
          {isEncrypted ? <>
            <label>New backup passphrase<input type="password" autoComplete="new-password" value={password}
              onChange={event => setPassword(event.target.value)} /></label>
            <label>Confirm passphrase<input type="password" autoComplete="new-password" value={repeat}
              onChange={event => setRepeat(event.target.value)} /></label>
            <p>Use at least 12 characters. Keep this passphrase safe. Lost passphrases cannot be recovered. Unlock after each restart.</p>
            {repeat && password !== repeat && <p role="alert">Passphrases must match.</p>}
          </> : <p role="note">Anyone with access to this folder can read these copies.</p>}
          <button type="button" className="primary-button" disabled={!canChoose} onClick={() => {
            void extraBackup.choose(isOneDrive, isEncrypted ? password : null);
            clear();
          }}>Choose folder and back up</button>
        </>}
        {(config || error) && <button type="button" className="secondary-button" onClick={() => {
          void extraBackup.disable(); clear(); setEncrypted(true);
        }}>Use local only · keep existing copies</button>}
        <p>Copies run at setup and on the first changed save each new day while unlocked. Local saves and ordinary exports remain unencrypted.</p>
      </fieldset>}
    {isBusy && <p role="status">Updating backups…</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}

export function UnlockRestore({ value, onClose, onReady }: { value: Envelope; onClose: () => void; onReady: (data: unknown) => void }) {
  const [password, setPassword] = useState('');
  const [hasError, setError] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const unlock = async () => {
    setBusy(true);
    setError(false);
    try {
      const key = await backupKey(password, value.salt);
      onReady(JSON.parse(await openBackup(value, key)));
    } catch {
      setError(true);
      setBusy(false);
    }
  };
  return <WorkspaceDialog title="Unlock backup" open onClose={onClose}>
    <form className="backup-settings" onSubmit={event => { event.preventDefault(); if (!isBusy) void unlock(); }}>
      <label>Backup passphrase<input type="password" autoComplete="off" value={password}
        onChange={event => setPassword(event.target.value)} /></label>
      <p>Review and confirm the restore after unlocking. Your current planner stays unchanged until then.</p>
      {hasError && <p role="alert">Check the passphrase and backup file. Nothing was restored.</p>}
      <button className="primary-button" disabled={isBusy || !password}>Unlock for review</button>
    </form>
  </WorkspaceDialog>;
}
