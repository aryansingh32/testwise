import { useState, type FormEvent } from 'react';
import { Button, ErrorBox, Field, Input } from '../components/ui';
import { login } from '../lib/api';
import { setAppearance, useAppearance, type AppearanceMode } from '../lib/appearance';

export function LoginPage() {
  const appearance = useAppearance();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-full items-center justify-center bg-gradient-to-br from-arena to-[#1e3a8a] p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-2xl">
        <label className="mb-4 flex items-center justify-end gap-2 text-xs font-medium text-gray-600">
          Appearance
          <select aria-label="Appearance" value={appearance} onChange={(event) => setAppearance(event.target.value as AppearanceMode)} className="min-h-11 rounded-lg border border-gray-200 bg-white px-2.5 text-xs">
            <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </label>
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-lg font-extrabold text-ink">T</div>
          <div>
            <h1 className="text-xl font-extrabold leading-none text-ink">
              Testwise<span className="text-brand-700"> Admin</span>
            </h1>
            <p className="text-[10px] font-semibold tracking-widest text-gray-600">CONTROL CENTER</p>
          </div>
        </div>
        <div className="space-y-4">
          <Field label="Email">
            <Input type="email" maxLength={254} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <Input type="password" maxLength={128} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorBox error={error} />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </div>
        <p className="mt-6 text-center text-xs text-gray-600">Authorized Testwise operators only. All actions are recorded.</p>
      </form>
    </main>
  );
}
