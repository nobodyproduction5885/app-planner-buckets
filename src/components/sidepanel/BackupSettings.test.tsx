import App from '../../App';
import * as encryption from '../../services/backupEncryption';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BackupSettings } from './BackupSettings';
import { extraBackup } from '../../services/extraBackup';
import { registerPlannerStorageRuntimeBridge, resetPlannerStorageRuntimeBridgeForTests } from '../../storage/plannerStorageBridge';
import { workspaceFixture } from '../../test/workspaceFixture';

afterEach(() => { localStorage.clear(); resetPlannerStorageRuntimeBridgeForTests(); vi.restoreAllMocks(); });

it('keeps browser sessions out of native folder selection', () => {
  const { container } = render(<BackupSettings />);
  expect(container).toBeEmptyDOMElement();
});

it('requires explicit selection and matching passphrases before choosing a cloud folder', () => {
  const choose = vi.spyOn(extraBackup, 'choose').mockResolvedValue(undefined);
  registerPlannerStorageRuntimeBridge({
    mode: 'desktop-file', getStatus: () => ({ writable: true }), save: async () => {},
  }, workspaceFixture(), null);
  render(<BackupSettings />);
  fireEvent.click(screen.getByText(/Backup settings/));
  fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'cloud' } });
  const button = screen.getByRole('button', { name: 'Choose folder and back up' });
  expect(button).toBeDisabled();
  const password = 'test only passphrase';
  fireEvent.change(screen.getByLabelText('New backup passphrase'), { target: { value: password } });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Confirm passphrase'), { target: { value: password } });
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(choose).toHaveBeenCalledWith(true, password);
  expect(screen.getByLabelText('New backup passphrase')).toHaveValue('');
});

it('requires an explicit restore confirmation even after unlocking a backup', async () => {
  const original = workspaceFixture();
  const replacement = workspaceFixture();
  replacement.projects[0].name = 'Synthetic replacement project';
  const key = 'planner-buckets:data:v2';
  localStorage.setItem(key, JSON.stringify(original));
  const envelope = { format: 'bsp-planner-encrypted', version: 1,
    salt: 's'.repeat(24), iv: 'i'.repeat(16), body: 'b'.repeat(24) };
  vi.spyOn(encryption, 'backupKey').mockResolvedValue({ key: {} as CryptoKey, salt: envelope.salt });
  const open = vi.spyOn(encryption, 'openBackup').mockRejectedValueOnce(new Error('Invalid'))
    .mockResolvedValue(JSON.stringify(replacement));
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /^Data$/ }));
  fireEvent.change(screen.getByLabelText('Restore planner data from JSON'), {
    target: { files: [{ name: 'synthetic.json', text: async () => JSON.stringify(envelope) }] },
  });
  const input = await screen.findByLabelText('Backup passphrase');
  expect(open).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'wrong synthetic password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock for review' }));
  await screen.findByText(/Nothing was restored/);
  expect(screen.queryByRole('button', { name: 'Confirm restore' })).toBeNull();
  fireEvent.change(input, { target: { value: 'valid synthetic password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock for review' }));
  await screen.findByRole('button', { name: 'Confirm restore' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel restore' }));
  expect(JSON.parse(localStorage.getItem(key)!).projects[0].name).toBe(original.projects[0].name);
});
