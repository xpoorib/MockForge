import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAppState } from '../state.js';
import type { ServerSettings as Settings } from '../../shared/schema.js';
import { Card, Field, Toggle, Kbd } from '../components/ui.js';
import { PageHeader } from './shared.js';
import { SHORTCUT_LIST } from '../App.js';

export function SettingsPage() {
  const { settings, refreshSettings, toast } = useAppState();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [health, setHealth] = useState<{ version: string; dataDir: string; node: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) setDraft(settings);
  }, [settings]);
  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);

  if (!draft) return <div className="p-8 text-sm text-ink-400">Loading settings…</div>;

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });
  const setCors = (patch: Partial<Settings['cors']>) => setDraft({ ...draft, cors: { ...draft.cors, ...patch } });
  const corsCredentialsInvalid = draft.cors.allowCredentials && draft.cors.origins.includes('*');

  const save = async () => {
    if (corsCredentialsInvalid) return toast('With credentials enabled, list explicit origins instead of *', 'error');
    setSaving(true);
    try {
      const updated: Settings = await api.settings.update(draft);
      setDraft(updated);
      await refreshSettings();
      toast('Settings saved', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-auto p-6 scrollbar-thin">
      <PageHeader
        title="Settings"
        subtitle="Mock server defaults, CORS and limits. Applied the next time the mock server starts (CORS and limits apply immediately)."
        actions={
          <button className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Mock server">
          <div className="space-y-4">
            <Field label="Default port" hint="Used when starting the mock server. Ports 1024–65535.">
              <input type="number" min={1024} max={65535} className="input font-mono" value={draft.mockPort} onChange={(e) => set({ mockPort: Math.round(Number(e.target.value)) })} />
            </Field>
            <div className="rounded-md border border-ink-700 bg-ink-850 p-3">
              <Toggle checked={draft.allowLan} onChange={(v) => set({ allowLan: v })} label="Allow LAN access (bind to 0.0.0.0)" />
              <p className="mt-2 text-xs text-ink-500">
                By default the mock listens on <code>127.0.0.1</code> only. Enabling LAN access lets other devices on your network reach it. Only enable this on trusted networks.
              </p>
            </div>
          </div>
        </Card>

        <Card title="CORS">
          <div className="space-y-4">
            <Toggle checked={draft.cors.enabled} onChange={(v) => setCors({ enabled: v })} label="Send CORS headers and answer preflight requests" />
            <Field label="Allowed origins" hint="Comma-separated, e.g. http://localhost:3000. Use * to allow any origin.">
              <input className="input font-mono text-xs" value={draft.cors.origins.join(', ')} onChange={(e) => setCors({ origins: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} disabled={!draft.cors.enabled} />
            </Field>
            <Field label="Allowed methods">
              <input className="input font-mono text-xs" value={draft.cors.methods} onChange={(e) => setCors({ methods: e.target.value })} disabled={!draft.cors.enabled} />
            </Field>
            <Field label="Allowed headers">
              <input className="input font-mono text-xs" value={draft.cors.headers} onChange={(e) => setCors({ headers: e.target.value })} disabled={!draft.cors.enabled} />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Toggle checked={draft.cors.allowCredentials} onChange={(v) => setCors({ allowCredentials: v })} label="Allow credentials" />
              <Field label="Preflight max-age (s)">
                <input type="number" min={0} max={86400} className="input" value={draft.cors.maxAge} onChange={(e) => setCors({ maxAge: Math.round(Number(e.target.value)) })} />
              </Field>
            </div>
            {corsCredentialsInvalid && <p className="text-xs text-rose-300">Credentials cannot be combined with “*”. List explicit origins.</p>}
          </div>
        </Card>

        <Card title="Limits & logs">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Max request body (KB)" hint="Larger bodies get 413">
              <input type="number" min={1} max={10240} className="input" value={Math.round(draft.maxRequestBytes / 1024)} onChange={(e) => set({ maxRequestBytes: Math.round(Number(e.target.value)) * 1024 })} />
            </Field>
            <Field label="Request log size">
              <input type="number" min={10} max={5000} className="input" value={draft.logLimit} onChange={(e) => set({ logLimit: Math.round(Number(e.target.value)) })} />
            </Field>
            <Field label="Tester history size">
              <input type="number" min={10} max={2000} className="input" value={draft.historyLimit} onChange={(e) => set({ historyLimit: Math.round(Number(e.target.value)) })} />
            </Field>
          </div>
        </Card>

        <Card title="About & data">
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            <dt className="text-ink-500">Version</dt>
            <dd className="font-mono text-ink-200">{health?.version ?? '—'}</dd>
            <dt className="text-ink-500">Runtime</dt>
            <dd className="font-mono text-ink-200">Node {health?.node?.replace(/^v/, '') ?? '—'}</dd>
            <dt className="text-ink-500">Data folder</dt>
            <dd className="break-all font-mono text-xs text-ink-200">{health?.dataDir ?? '—'}</dd>
          </dl>
          <p className="mt-3 text-xs text-ink-500">
            Everything is stored in a local SQLite database in the data folder. Back it up by exporting projects, or copy the folder while the server is stopped.
          </p>
        </Card>

        <Card title="Keyboard shortcuts" className="xl:col-span-2">
          <table className="w-full text-sm">
            <tbody>
              {SHORTCUT_LIST.map(([keys, desc]) => (
                <tr key={keys} className="border-b border-ink-800 last:border-0">
                  <td className="w-40 py-2"><Kbd>{keys}</Kbd></td>
                  <td className="py-2 text-ink-300">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
