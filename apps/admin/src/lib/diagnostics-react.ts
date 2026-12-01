import { useEffect, useState } from 'react';
import { getDiagnostics, subscribeDiagnostics, type DiagnosticEntry } from './diagnostics';

export * from './diagnostics';

export function useDiagnosticsSnapshot(): DiagnosticEntry[] {
  const [snap, setSnap] = useState<DiagnosticEntry[]>(() => getDiagnostics());
  useEffect(() => {
    setSnap(getDiagnostics());
    return subscribeDiagnostics(() => setSnap(getDiagnostics()));
  }, []);
  return snap;
}
