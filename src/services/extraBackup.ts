import { invoke } from '@tauri-apps/api/core';
import { backupKey, isEnvelope, openBackup, sealBackup, type BackupKey, type Envelope } from './backupEncryption';

type Config = { id: string; proof: Envelope | null; last: string | null; oneDrive: boolean };
type State = { config: Config | null; isBusy: boolean; isLocked: boolean; error: string | null };
type Command = (name: string, args: Record<string, unknown>) => Promise<unknown>;

function configFrom(value: unknown): Config {
  const config = value as Config;
  if (!config || typeof config.id !== 'string' || !/^[a-f0-9]{32}$/.test(config.id)
    || typeof config.oneDrive !== 'boolean' || !(config.proof === null || isEnvelope(config.proof))
    || !(config.last === null || typeof config.last === 'string')) throw new Error('Invalid settings.');
  return config;
}

function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

const failure = 'Extra copy unavailable. Check folder access, free space and backup size. Local storage is independent.';
export class ExtraBackup {
  private state: State = { config: null, isBusy: false, isLocked: false, error: null };
  private listeners = new Set<() => void>();
  private material: BackupKey | null = null;
  private latest = '';
  private session = 0;
  private pending = false;
  constructor(private command: Command = invoke) {}
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(value: Partial<State>) {
    this.state = { ...this.state, ...value };
    this.listeners.forEach(listener => listener());
  }
  private async run(operation: () => Promise<void>, error = failure) {
    if (!this.session || this.state.isBusy) return;
    this.update({ isBusy: true, error: null });
    try { await operation(); }
    catch { this.update({ error }); }
    finally {
      this.update({ isBusy: false });
      if (this.pending) {
        this.pending = false;
        if (!this.state.error) this.checkDay();
      }
    }
  }
  start(session: number, initial: string) {
    this.session = session;
    this.latest = initial;
    return this.run(async () => {
      const value = await this.command('backup_settings', { session });
      const config = value === null ? null : configFrom(value);
      this.update({ config, isLocked: Boolean(config?.proof) });
    });
  }
  private checkDay() {
    const { config, isLocked } = this.state;
    if (config && !isLocked && config.last !== today()) void this.copy();
  }
  saved(session: number, data: string) {
    if (!session || session !== this.session) return;
    this.latest = data;
    if (this.state.isBusy) this.pending = true;
    else this.checkDay();
  }
  private async write() {
    const { config } = this.state;
    if (!config || !this.latest || (config.proof && !this.material)) throw new Error('Backup locked.');
    const day = today();
    const sealed = config.proof ? JSON.stringify(await sealBackup(this.latest, this.material!)) : null;
    const result = configFrom(await this.command('backup_write', { session: this.session, id: config.id, day, sealed }));
    if (result.id !== config.id || result.last !== day || Boolean(result.proof) !== Boolean(config.proof)) {
      throw new Error('Missing receipt.');
    }
    this.update({ config: result });
  }
  copy = () => this.run(() => this.write());
  choose = (oneDrive: boolean, password: string | null) => this.run(async () => {
    const id = crypto.randomUUID().replaceAll('-', '');
    const material = password === null ? null : await backupKey(password);
    const proof = material ? await sealBackup(id, material, 'check') : null;
    const value = await this.command('backup_choose', { session: this.session, oneDrive, proof, id });
    if (value === null) return;
    const config = configFrom(value);
    if (config.id !== id || Boolean(material) !== Boolean(config.proof)) throw new Error('Settings mismatch.');
    this.material = material;
    this.update({ config, isLocked: false });
    await this.write();
  });
  unlock = (password: string) => this.run(async () => {
    const config = this.state.config;
    if (!config?.proof) return;
    const key = await backupKey(password, config.proof.salt);
    if (await openBackup(config.proof, key, 'check') !== config.id) throw new Error('Invalid passphrase.');
    this.material = key;
    this.update({ isLocked: false });
    this.pending = true;
  }, 'Could not unlock extra copies. Check the passphrase.');
  disable = () => this.run(async () => {
    await this.command('backup_disable', { session: this.session });
    this.material = null;
    this.update({ config: null, isLocked: false });
  });
}
export const extraBackup = new ExtraBackup();
