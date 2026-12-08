import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Shield,
  AlertTriangle,
  Wifi,
  Globe,
  Lock,
  FileText,
  Plus,
  Play,
  RefreshCw,
  Trash2,
  CheckCircle2,
  ScanSearch,
} from 'lucide-react';
import { api, can } from '../lib/api';
import {
  cx,
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  QueryNotice,
  Select,
  Table,
  TabBar,
  Textarea,
  Toggle,
} from '../components/ui';
import { ThreatMap, type ThreatPoint } from '../components/ThreatMap';
import { MetricWidget, MetricGrid } from '../components/MetricWidget';

interface BlockedIP {
  id: string;
  cidr: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
  expiresAt: string | null;
  isPermanent: boolean;
}

interface BlockedDevice {
  id: string;
  fingerprint: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
  expiresAt: string | null;
  userId?: string | null;
}

interface RateLimitRule {
  id: string;
  path: string;
  method: string;
  limit: number;
  windowMs: number;
  keyGenerator: string;
  enabled: boolean;
}

interface WAFRule {
  id: string;
  name: string;
  description: string;
  condition: string;
  action: 'block' | 'challenge' | 'log' | 'rate_limit';
  priority: number;
  enabled: boolean;
  testMode: boolean;
}

interface FraudAlert {
  id: string;
  userId: string;
  type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  evidence?: Record<string, unknown>;
  status: 'open' | 'investigating' | 'confirmed_fraud' | 'false_positive' | 'resolved' | 'pending';
  assignedTo?: string | null;
  createdAt: string;
}

interface CoinIntegrityDiscrepancy {
  userId: string;
  expectedBalance: number;
  actualBalance: number;
  discrepancy: number;
  lastVerified: string;
}

interface CoinIntegrityResponse {
  totalChecked: number;
  healthyCount: number;
  discrepancies: CoinIntegrityDiscrepancy[];
  lastVerified: string;
}

interface OWASPStatus {
  category: string;
  status: 'protected' | 'partial' | 'exposed';
  details: string;
  lastTested: string;
}

interface SecurityLiveStats {
  activeBlockedIPs: number;
  activeBlockedDevices: number;
  blockedRequestsLast24h: number;
  fraudAlertsOpen: number;
  threats: ThreatPoint[];
}

type ModalState =
  | { type: 'block-ip' }
  | { type: 'block-device' }
  | { type: 'rate-limit'; editing?: RateLimitRule }
  | { type: 'waf-rule'; editing?: WAFRule }
  | { type: 'test-waf'; initialPattern?: string }
  | { type: 'verify-coins' }
  | { type: 'fraud-detail'; alert: FraudAlert }
  | null;

export function SecurityDashboard() {
  const writable = can('security.write');
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionPending, setActionPending] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'ip-blocks' | 'device-bans' | 'rate-limits' | 'waf' | 'fraud' | 'owasp'
  >('overview');
  const [openModal, setOpenModal] = useState<ModalState>(null);

  const { data: blockedIPs, error: ipError, refetch: refetchIPs } = useQuery({
    queryKey: ['blocked-ips'],
    queryFn: () => api<BlockedIP[]>('/v1/admin/enterprise/security/blocked-ips'),
  });

  const { data: blockedDevices, error: deviceError, refetch: refetchDevices } = useQuery({
    queryKey: ['blocked-devices'],
    queryFn: () => api<BlockedDevice[]>('/v1/admin/enterprise/security/blocked-devices'),
  });

  const { data: rateLimits, error: rlError, refetch: refetchRateLimits } = useQuery({
    queryKey: ['rate-limits'],
    queryFn: () => api<RateLimitRule[]>('/v1/admin/enterprise/security/rate-limits'),
  });

  const { data: wafRules, error: wafError, refetch: refetchWAF } = useQuery({
    queryKey: ['waf-rules'],
    queryFn: () => api<WAFRule[]>('/v1/admin/enterprise/security/waf-rules'),
  });

  const { data: fraudAlerts, error: fraudError, refetch: refetchFraud } = useQuery({
    queryKey: ['fraud-alerts'],
    queryFn: () => api<FraudAlert[]>('/v1/admin/enterprise/security/fraud-alerts'),
  });

  const { data: owaspStatus, error: owaspError, refetch: refetchOwasp } = useQuery({
    queryKey: ['owasp-status'],
    queryFn: () => api<OWASPStatus[]>('/v1/admin/enterprise/security/owasp-status'),
  });

  const { data: liveStats, refetch: refetchLive } = useQuery({
    queryKey: ['security-live'],
    queryFn: () => api<SecurityLiveStats>('/v1/admin/enterprise/security/live'),
    refetchInterval: 30000,
  });

  const tabs = [
    { id: 'overview', label: 'Overview', icon: Shield },
    { id: 'ip-blocks', label: 'IP Blocks', icon: Globe },
    { id: 'device-bans', label: 'Device Bans', icon: Wifi },
    { id: 'rate-limits', label: 'Rate Limits', icon: Lock },
    { id: 'waf', label: 'WAF Rules', icon: FileText },
    { id: 'fraud', label: 'Fraud Alerts', icon: AlertTriangle },
    { id: 'owasp', label: 'OWASP Top 10', icon: Shield },
  ];

  async function refreshAllSecurity() {
    await Promise.all([
      refetchIPs(),
      refetchDevices(),
      refetchRateLimits(),
      refetchWAF(),
      refetchFraud(),
      refetchOwasp(),
      refetchLive(),
    ]);
  }

  async function unblockIP(id: string) {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/blocked-ips/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await Promise.all([refetchIPs(), refetchLive()]);
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function unblockDevice(id: string) {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/blocked-devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await Promise.all([refetchDevices(), refetchLive()]);
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function toggleRateLimit(rule: RateLimitRule) {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/rate-limits/${encodeURIComponent(rule.id)}`, {
        method: 'PATCH',
        json: { enabled: !rule.enabled },
      });
      await refetchRateLimits();
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function deleteRateLimit(id: string) {
    if (actionPending) return;
    if (!window.confirm('Delete this rate limit rule?')) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/rate-limits/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refetchRateLimits();
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function patchWafRule(id: string, patch: Partial<Pick<WAFRule, 'enabled' | 'testMode'>>) {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/waf-rules/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        json: patch,
      });
      await refetchWAF();
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function deleteWafRule(id: string) {
    if (actionPending) return;
    if (!window.confirm('Delete this WAF rule?')) return;
    setActionPending(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/security/waf-rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refetchWAF();
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  async function runFraudScan() {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    setActionNotice('');
    try {
      const res = await api<{ scannedUsers?: number; createdAlerts?: number; alertsCreated?: number }>('/v1/admin/enterprise/security/fraud-alerts/scan', {
        method: 'POST',
      });
      const created = res.createdAlerts ?? res.alertsCreated ?? 0;
      setActionNotice(`Fraud scan complete${res.scannedUsers !== undefined ? ` (${res.scannedUsers} users checked)` : ''}: ${created} new alert(s).`);
      await Promise.all([refetchFraud(), refetchLive()]);
    } catch (error) {
      setActionError(error);
    } finally {
      setActionPending(false);
    }
  }

  const renderModals = () => {
    if (!openModal) return null;
    if (openModal.type === 'block-ip') {
      return (
        <BlockIPModal
          onClose={() => setOpenModal(null)}
          onSaved={async () => {
            setOpenModal(null);
            await Promise.all([refetchIPs(), refetchLive()]);
          }}
        />
      );
    }
    if (openModal.type === 'block-device') {
      return (
        <BlockDeviceModal
          onClose={() => setOpenModal(null)}
          onSaved={async () => {
            setOpenModal(null);
            await Promise.all([refetchDevices(), refetchLive()]);
          }}
        />
      );
    }
    if (openModal.type === 'rate-limit') {
      return (
        <RateLimitModal
          editing={openModal.editing}
          onClose={() => setOpenModal(null)}
          onSaved={async () => {
            setOpenModal(null);
            await refetchRateLimits();
          }}
        />
      );
    }
    if (openModal.type === 'waf-rule') {
      return (
        <WAFRuleModal
          editing={openModal.editing}
          onClose={() => setOpenModal(null)}
          onSaved={async () => {
            setOpenModal(null);
            await refetchWAF();
          }}
        />
      );
    }
    if (openModal.type === 'test-waf') {
      return (
        <TestWAFModal
          initialPattern={openModal.initialPattern}
          onClose={() => setOpenModal(null)}
        />
      );
    }
    if (openModal.type === 'verify-coins') {
      return (
        <VerifyCoinsModal
          writable={writable}
          onClose={() => setOpenModal(null)}
          onAlertsRaised={async () => {
            await Promise.all([refetchFraud(), refetchLive()]);
          }}
        />
      );
    }
    if (openModal.type === 'fraud-detail') {
      return (
        <FraudAlertModal
          alert={openModal.alert}
          writable={writable}
          onClose={() => setOpenModal(null)}
          onSaved={async () => {
            setOpenModal(null);
            await Promise.all([refetchFraud(), refetchLive()]);
          }}
        />
      );
    }
    return null;
  };

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => {
          setActionError(null);
          setActionNotice('');
          setActiveTab(id as typeof activeTab);
        }}
        label="SecurityDashboard sections"
      />
      {renderModals()}

      {Boolean(actionError) && (
        <div className="mb-4">
          <ErrorBox error={actionError} />
        </div>
      )}
      {actionNotice && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]"
        >
          {actionNotice}
        </div>
      )}

      {activeTab === 'overview' && (
        <>
          <PageHeader
            title="Security Dashboard"
            subtitle="Real-time threat monitoring, access control, coin ledger integrity, and OWASP posture"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => void refreshAllSecurity()}>
                  <RefreshCw className="h-4 w-4" /> Refresh
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setOpenModal({ type: 'test-waf' })}>
                  <Play className="h-4 w-4" /> Test WAF Sandbox
                </Button>
                <Button size="sm" onClick={() => setOpenModal({ type: 'verify-coins' })}>
                  <CheckCircle2 className="h-4 w-4" /> Verify Coin Integrity
                </Button>
              </div>
            }
          />

          <MetricGrid columns={4}>
            <MetricWidget
              title="Active IP Blocks"
              value={liveStats?.activeBlockedIPs ?? blockedIPs?.length ?? 0}
              status="ok"
              unit="blocks"
            />
            <MetricWidget
              title="Banned Devices"
              value={liveStats?.activeBlockedDevices ?? blockedDevices?.length ?? 0}
              status="ok"
              unit="devices"
            />
            <MetricWidget
              title="Open Fraud Alerts"
              value={liveStats?.fraudAlertsOpen ?? fraudAlerts?.filter((f) => f.status === 'open').length ?? 0}
              status={
                fraudAlerts?.some((f) => f.severity === 'critical' && f.status === 'open')
                  ? 'critical'
                  : (liveStats?.fraudAlertsOpen ?? 0) > 0
                    ? 'warning'
                    : 'ok'
              }
              unit="alerts"
            />
            <MetricWidget
              title="Blocked Requests (24h)"
              value={liveStats?.blockedRequestsLast24h ?? 0}
              status={(liveStats?.blockedRequestsLast24h ?? 0) > 50 ? 'warning' : 'ok'}
              unit={`${wafRules?.filter((r) => r.enabled && !r.testMode).length ?? 0} WAF live`}
            />
          </MetricGrid>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card title="Global Threat Map (24h Live Signals)">
              <ThreatMap threats={liveStats?.threats ?? []} height={420} />
            </Card>

            <Card title="OWASP Top 10 Compliance">
              {owaspError ? (
                <ErrorBox error={owaspError} />
              ) : owaspStatus ? (
                <div className="space-y-2.5">
                  {owaspStatus.map((item, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Badge
                          tone={
                            item.status === 'protected'
                              ? 'green'
                              : item.status === 'partial'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {item.status}
                        </Badge>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{item.category}</p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{item.details}</p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {new Date(item.lastTested).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <QueryNotice error={null} onRetry={() => void refetchOwasp()} loadingLabel="Checking compliance…" />
              )}
            </Card>
          </div>
        </>
      )}

      {activeTab === 'ip-blocks' && (
        <>
          <PageHeader
            title="IP Blocklist"
            subtitle="Manage CIDR-based IP blocks with temporary or permanent enforcement"
            actions={
              writable && (
                <Button onClick={() => setOpenModal({ type: 'block-ip' })}>
                  <Plus className="h-4 w-4" /> Block IP / CIDR
                </Button>
              )
            }
          />

          <Card>
            {ipError ? (
              <ErrorBox error={ipError} />
            ) : !blockedIPs ? (
              <QueryNotice error={null} onRetry={() => void refetchIPs()} loadingLabel="Loading blocked IPs…" />
            ) : !blockedIPs.length ? (
              <Empty>No IP blocks configured</Empty>
            ) : (
              <Table head={['CIDR', 'Reason', 'Blocked By', 'Blocked At', 'Expires', 'Type', 'Actions']}>
                {blockedIPs.map((ip) => (
                  <tr key={ip.id}>
                    <td className="px-4 py-3 font-mono text-sm">{ip.cidr}</td>
                    <td className="max-w-xs truncate px-4 py-3 text-sm">{ip.reason}</td>
                    <td className="px-4 py-3 text-sm">{ip.blockedBy}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {new Date(ip.blockedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {ip.expiresAt ? (
                        new Date(ip.expiresAt).toLocaleString()
                      ) : (
                        <span className="text-slate-400">Never</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ip.isPermanent ? 'red' : 'amber'}>
                        {ip.isPermanent ? 'Permanent' : 'Temporary'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {writable && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={actionPending}
                          onClick={() => void unblockIP(ip.id)}
                        >
                          Unblock
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'device-bans' && (
        <>
          <PageHeader
            title="Device Bans"
            subtitle="Manage device fingerprint bans enforced by the security middleware"
            actions={
              writable && (
                <Button onClick={() => setOpenModal({ type: 'block-device' })}>
                  <Plus className="h-4 w-4" /> Ban Device
                </Button>
              )
            }
          />

          <Card>
            {deviceError ? (
              <ErrorBox error={deviceError} />
            ) : !blockedDevices ? (
              <QueryNotice error={null} onRetry={() => void refetchDevices()} loadingLabel="Loading banned devices…" />
            ) : !blockedDevices.length ? (
              <Empty>No banned devices configured</Empty>
            ) : (
              <Table head={['Fingerprint', 'Reason', 'Blocked By', 'Blocked At', 'Expires', 'User', 'Actions']}>
                {blockedDevices.map((dev) => (
                  <tr key={dev.id}>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-xs">{dev.fingerprint}</td>
                    <td className="px-4 py-3 text-sm">{dev.reason}</td>
                    <td className="px-4 py-3 text-sm">{dev.blockedBy}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {new Date(dev.blockedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {dev.expiresAt ? new Date(dev.expiresAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{dev.userId || '—'}</td>
                    <td className="px-4 py-3">
                      {writable && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={actionPending}
                          onClick={() => void unblockDevice(dev.id)}
                        >
                          Unban
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'rate-limits' && (
        <>
          <PageHeader
            title="Rate Limit Rules"
            subtitle="Configure dynamic per-endpoint request thresholds"
            actions={
              writable && (
                <Button onClick={() => setOpenModal({ type: 'rate-limit' })}>
                  <Plus className="h-4 w-4" /> Add Rule
                </Button>
              )
            }
          />

          <Card>
            {rlError ? (
              <ErrorBox error={rlError} />
            ) : !rateLimits ? (
              <QueryNotice error={null} onRetry={() => void refetchRateLimits()} loadingLabel="Loading rate limits…" />
            ) : !rateLimits.length ? (
              <Empty>No custom rate limit rules configured</Empty>
            ) : (
              <Table head={['Path', 'Method', 'Limit', 'Window', 'Scope', 'Enabled', 'Actions']}>
                {rateLimits.map((rl) => (
                  <tr key={rl.id}>
                    <td className="px-4 py-3 font-mono text-sm">{rl.path}</td>
                    <td className="px-4 py-3">
                      <Badge tone="blue">{rl.method}</Badge>
                    </td>
                    <td className="px-4 py-3 text-sm">{rl.limit} req</td>
                    <td className="px-4 py-3 text-sm">{Math.round(rl.windowMs / 1000)}s</td>
                    <td className="px-4 py-3 text-sm capitalize">{rl.keyGenerator}</td>
                    <td className="px-4 py-3">
                      <Badge tone={rl.enabled ? 'green' : 'gray'}>{rl.enabled ? 'Enabled' : 'Disabled'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {writable && (
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={actionPending}
                            onClick={() => void toggleRateLimit(rl)}
                          >
                            {rl.enabled ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpenModal({ type: 'rate-limit', editing: rl })}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-rose-700"
                            aria-label={`Delete rate limit ${rl.path}`}
                            disabled={actionPending}
                            onClick={() => void deleteRateLimit(rl.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'waf' && (
        <>
          <PageHeader
            title="WAF Rules"
            subtitle="Web Application Firewall rules with live regex/substring test sandbox"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setOpenModal({ type: 'test-waf' })}>
                  <Play className="h-4 w-4" /> Test Rule Sandbox
                </Button>
                {writable && (
                  <Button onClick={() => setOpenModal({ type: 'waf-rule' })}>
                    <Plus className="h-4 w-4" /> Add Rule
                  </Button>
                )}
              </div>
            }
          />

          <Card>
            {wafError ? (
              <ErrorBox error={wafError} />
            ) : !wafRules ? (
              <QueryNotice error={null} onRetry={() => void refetchWAF()} loadingLabel="Loading WAF rules…" />
            ) : !wafRules.length ? (
              <Empty>No WAF rules configured</Empty>
            ) : (
              <Table head={['Name', 'Condition', 'Action', 'Priority', 'Enabled', 'Mode', 'Actions']}>
                {wafRules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{rule.name}</p>
                      {rule.description && (
                        <p className="max-w-xs truncate text-xs text-slate-500 dark:text-slate-400">
                          {rule.description}
                        </p>
                      )}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-xs">{rule.condition}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          rule.action === 'block'
                            ? 'red'
                            : rule.action === 'challenge'
                              ? 'amber'
                              : 'blue'
                        }
                      >
                        {rule.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-sm">{rule.priority}</td>
                    <td className="px-4 py-3">
                      <Badge tone={rule.enabled ? 'green' : 'gray'}>{rule.enabled ? 'Yes' : 'No'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={rule.testMode ? 'amber' : 'green'}>
                        {rule.testMode ? 'Test Mode' : 'Live'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setOpenModal({ type: 'test-waf', initialPattern: rule.condition })}
                        >
                          Test
                        </Button>
                        {writable && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={actionPending}
                              onClick={() => void patchWafRule(rule.id, { enabled: !rule.enabled })}
                            >
                              {rule.enabled ? 'Disable' : 'Enable'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={actionPending}
                              onClick={() => void patchWafRule(rule.id, { testMode: !rule.testMode })}
                            >
                              {rule.testMode ? 'Go Live' : 'Set Test'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setOpenModal({ type: 'waf-rule', editing: rule })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-rose-700"
                              aria-label={`Delete WAF rule ${rule.name}`}
                              disabled={actionPending}
                              onClick={() => void deleteWafRule(rule.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'fraud' && (
        <>
          <PageHeader
            title="Fraud Alerts"
            subtitle="Automated fraud detection alerts for coin manipulation, multi-account IP abuse, and velocity anomalies"
            actions={
              writable && (
                <Button variant="secondary" disabled={actionPending} onClick={() => void runFraudScan()}>
                  <ScanSearch className="h-4 w-4" /> {actionPending ? 'Scanning…' : 'Scan for Fraud'}
                </Button>
              )
            }
          />

          <Card>
            {fraudError ? (
              <ErrorBox error={fraudError} />
            ) : !fraudAlerts ? (
              <QueryNotice error={null} onRetry={() => void refetchFraud()} loadingLabel="Loading fraud alerts…" />
            ) : !fraudAlerts.length ? (
              <Empty>No fraud alerts recorded</Empty>
            ) : (
              <Table head={['ID', 'User', 'Type', 'Severity', 'Status', 'Description', 'Created', 'Actions']}>
                {fraudAlerts.map((alert) => (
                  <tr key={alert.id}>
                    <td className="px-4 py-3 font-mono text-xs">{alert.id.slice(0, 12)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{alert.userId}</td>
                    <td className="px-4 py-3 capitalize">{alert.type.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          alert.severity === 'critical'
                            ? 'red'
                            : alert.severity === 'high'
                              ? 'amber'
                              : alert.severity === 'medium'
                                ? 'blue'
                                : 'gray'
                        }
                      >
                        {alert.severity}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          alert.status === 'open' || alert.status === 'confirmed_fraud'
                            ? 'red'
                            : alert.status === 'investigating'
                              ? 'amber'
                              : 'green'
                        }
                      >
                        {alert.status.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="max-w-md truncate px-4 py-3 text-sm">{alert.description}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {new Date(alert.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpenModal({ type: 'fraud-detail', alert })}
                      >
                        Triage
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'owasp' && (
        <>
          <PageHeader
            title="OWASP Top 10 Compliance"
            subtitle="Security posture across OWASP Top 10 categories"
            actions={
              <Button variant="secondary" size="sm" onClick={() => void refetchOwasp()}>
                <RefreshCw className="h-4 w-4" /> Refresh Checks
              </Button>
            }
          />

          <Card>
            {owaspError ? (
              <ErrorBox error={owaspError} />
            ) : !owaspStatus ? (
              <QueryNotice error={null} onRetry={() => void refetchOwasp()} loadingLabel="Loading OWASP status…" />
            ) : (
              <Table head={['Category', 'Status', 'Details', 'Last Tested']}>
                {owaspStatus.map((item, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3 font-medium">{item.category}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          item.status === 'protected'
                            ? 'green'
                            : item.status === 'partial'
                              ? 'amber'
                              : 'red'
                        }
                      >
                        {item.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{item.details}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {new Date(item.lastTested).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function BlockIPModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [cidr, setCidr] = useState('');
  const [reason, setReason] = useState('');
  const [isPermanent, setIsPermanent] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/security/blocked-ips', {
        method: 'POST',
        json: {
          cidr: cidr.trim(),
          reason: reason.trim(),
          isPermanent,
          expiresAt: !isPermanent && expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Block IP or CIDR Range">
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field label="IP Address or CIDR" hint="Example: 203.0.113.10 or 203.0.113.0/24">
          <Input required value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="198.51.100.42" />
        </Field>
        <Field label="Reason">
          <Textarea required minLength={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Toggle checked={isPermanent} onChange={setIsPermanent} label="Permanent block" />
        {!isPermanent && (
          <Field label="Expires at">
            <Input type="datetime-local" required value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </Field>
        )}
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={busy || !cidr.trim() || reason.trim().length < 2}>
            {busy ? 'Blocking…' : 'Block IP'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function BlockDeviceModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [fingerprint, setFingerprint] = useState('');
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/security/blocked-devices', {
        method: 'POST',
        json: {
          fingerprint: fingerprint.trim(),
          userId: userId.trim() || null,
          reason: reason.trim(),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Ban Device Fingerprint">
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field label="Device Fingerprint">
          <Input required minLength={4} value={fingerprint} onChange={(e) => setFingerprint(e.target.value)} />
        </Field>
        <Field label="Associated User ID (optional)">
          <Input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Optional user ID" />
        </Field>
        <Field label="Reason">
          <Textarea required minLength={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Expires at (optional)">
          <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={busy || fingerprint.trim().length < 4 || reason.trim().length < 2}>
            {busy ? 'Banning…' : 'Ban Device'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RateLimitModal({
  editing,
  onClose,
  onSaved,
}: {
  editing?: RateLimitRule;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [path, setPath] = useState(editing?.path ?? '/v1/');
  const [method, setMethod] = useState(editing?.method ?? 'ALL');
  const [limit, setLimit] = useState(editing?.limit ?? 60);
  const [windowSeconds, setWindowSeconds] = useState(editing ? Math.max(1, Math.round(editing.windowMs / 1000)) : 60);
  const [keyGenerator, setKeyGenerator] = useState(editing?.keyGenerator ?? 'ip');
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = {
        path: path.trim(),
        method,
        limit: Number(limit),
        windowSeconds: Number(windowSeconds),
        keyGenerator,
        enabled,
      };
      if (editing) {
        await api(`/v1/admin/enterprise/security/rate-limits/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          json: payload,
        });
      } else {
        await api('/v1/admin/enterprise/security/rate-limits', {
          method: 'POST',
          json: payload,
        });
      }
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={editing ? 'Edit Rate Limit Rule' : 'Create Rate Limit Rule'}>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field label="Path Prefix">
          <Input required value={path} onChange={(e) => setPath(e.target.value)} placeholder="/v1/auth/login" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="HTTP Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Scope Key">
            <Select value={keyGenerator} onChange={(e) => setKeyGenerator(e.target.value)}>
              {['ip', 'user', 'device', 'composite'].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Request Limit">
            <Input type="number" min={1} max={1000000} required value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
          </Field>
          <Field label="Window (seconds)">
            <Input type="number" min={1} max={86400} required value={windowSeconds} onChange={(e) => setWindowSeconds(Number(e.target.value))} />
          </Field>
        </div>
        <Toggle checked={enabled} onChange={setEnabled} label="Rule enabled" />
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !path.trim()}>
            {busy ? 'Saving…' : editing ? 'Update Rule' : 'Create Rule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function WAFRuleModal({
  editing,
  onClose,
  onSaved,
}: {
  editing?: WAFRule;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [condition, setCondition] = useState(editing?.condition ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [target, setTarget] = useState<'uri' | 'body' | 'headers' | 'query' | 'ip' | 'user_agent'>('uri');
  const [action, setAction] = useState<WAFRule['action']>(editing?.action ?? 'block');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [priority, setPriority] = useState(editing?.priority ?? 100);
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [testMode, setTestMode] = useState(editing?.testMode ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        condition: condition.trim(),
        description: description.trim(),
        target,
        action,
        severity,
        priority: Number(priority),
        enabled,
        testMode,
      };
      if (editing) {
        await api(`/v1/admin/enterprise/security/waf-rules/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          json: payload,
        });
      } else {
        await api('/v1/admin/enterprise/security/waf-rules', {
          method: 'POST',
          json: payload,
        });
      }
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={editing ? 'Edit WAF Rule' : 'Create WAF Rule'} wide>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rule Name">
            <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Block SQLi UNION" />
          </Field>
          <Field label="Priority (0-1000)">
            <Input type="number" min={0} max={1000} value={priority} onChange={(e) => setPriority(Number(e.target.value))} />
          </Field>
          <Field label="Target">
            <Select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
              {['uri', 'body', 'headers', 'query', 'ip', 'user_agent'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Action">
            <Select value={action} onChange={(e) => setAction(e.target.value as WAFRule['action'])}>
              {['block', 'log', 'challenge', 'rate_limit'].map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Condition / Regex Pattern">
          <Input required value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="union\s+select|<script" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Severity">
            <Select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
              {['low', 'medium', 'high', 'critical'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={enabled} onChange={setEnabled} label="Rule enabled" />
          <Toggle checked={testMode} onChange={setTestMode} label="Test mode (log only, do not block)" />
        </div>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || name.trim().length < 2 || !condition.trim()}>
            {busy ? 'Saving…' : editing ? 'Update Rule' : 'Create Rule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function TestWAFModal({ initialPattern, onClose }: { initialPattern?: string; onClose: () => void }) {
  const [pattern, setPattern] = useState(initialPattern ?? 'union\\s+select|<script');
  const [target, setTarget] = useState<'uri' | 'body' | 'headers' | 'query' | 'ip' | 'user_agent'>('uri');
  const [sample, setSample] = useState('/v1/search?q=1 UNION SELECT * FROM users');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<{
    matched: boolean;
    mode: string;
    regexError: string | null;
    target: string;
  } | null>(null);

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ matched: boolean; mode: string; regexError: string | null; target: string }>(
        '/v1/admin/enterprise/security/waf-rules/test',
        {
          method: 'POST',
          json: { pattern, target, sample },
        },
      );
      setResult(res);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="WAF Rule Test Sandbox" wide>
      <form className="space-y-4" onSubmit={(e) => void runTest(e)}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Target" className="sm:col-span-1">
            <Select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
              {['uri', 'body', 'headers', 'query', 'ip', 'user_agent'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Pattern / Regex" className="sm:col-span-2">
            <Input required value={pattern} onChange={(e) => setPattern(e.target.value)} />
          </Field>
        </div>
        <Field label="Sample Request Payload / URI">
          <Textarea rows={4} value={sample} onChange={(e) => setSample(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        {result && (
          <div
            role="status"
            className={cx(
              'rounded-xl border p-3.5 text-sm',
              result.matched
                ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]',
            )}
          >
            <p className="font-bold">
              {result.matched ? 'MATCHED — Request would trigger this WAF rule' : 'NO MATCH — Request passes this rule'}
            </p>
            <p className="mt-1 text-xs">
              Evaluator mode: <span className="font-mono">{result.mode}</span> · Target: <span className="font-mono">{result.target}</span>
            </p>
            {result.regexError && <p className="mt-1 text-xs font-semibold">Regex fallback notice: {result.regexError}</p>}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={busy || !pattern.trim()}>
            {busy ? 'Testing…' : 'Run Sandbox Test'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VerifyCoinsModal({
  writable,
  onClose,
  onAlertsRaised,
}: {
  writable: boolean;
  onClose: () => void;
  onAlertsRaised: () => Promise<void>;
}) {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['coin-integrity'],
    queryFn: () => api<CoinIntegrityResponse>('/v1/admin/enterprise/security/coin-integrity'),
  });
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<unknown>(null);
  const [verifyReport, setVerifyReport] = useState<CoinIntegrityResponse | null>(null);

  const report = verifyReport ?? data;

  async function triggerFullVerify() {
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await api<CoinIntegrityResponse>('/v1/admin/enterprise/security/coin-integrity/verify', {
        method: 'POST',
      });
      setVerifyReport(res);
      await onAlertsRaised();
    } catch (err) {
      setVerifyError(err);
    } finally {
      setVerifying(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Coin Ledger Integrity Verification" wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Compares every student wallet total (<span className="font-mono">purchased + earned + held</span>) against the double-entry sum of <span className="font-mono">WalletTxn</span> rows.
        </p>

        <ErrorBox error={error ?? verifyError} />

        {isLoading && !report ? (
          <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Auditing wallets…" />
        ) : report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">Wallets Checked</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums">{report.totalChecked}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-[#143b35]">
                <p className="text-xs text-emerald-800 dark:text-[#8ee5c0]">Healthy Wallets</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-900 dark:text-[#8ee5c0]">
                  {report.healthyCount}
                </p>
              </div>
              <div
                className={cx(
                  'rounded-xl border p-3',
                  report.discrepancies.length > 0
                    ? 'border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-[#44242c]'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60',
                )}
              >
                <p className="text-xs text-slate-600 dark:text-slate-300">Discrepancies</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums">{report.discrepancies.length}</p>
              </div>
            </div>

            {report.discrepancies.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]">
                All {report.totalChecked} wallets match their transaction ledger sums cleanly (last verified {new Date(report.lastVerified).toLocaleString()}).
              </div>
            ) : (
              <Table head={['User ID', 'Expected Balance', 'Actual Balance', 'Discrepancy', 'Verified At']}>
                {report.discrepancies.map((d) => (
                  <tr key={d.userId}>
                    <td className="px-4 py-2 font-mono text-xs">{d.userId}</td>
                    <td className="px-4 py-2 font-mono text-sm">{d.expectedBalance}</td>
                    <td className="px-4 py-2 font-mono text-sm">{d.actualBalance}</td>
                    <td className="px-4 py-2 font-mono text-sm font-bold text-rose-700 dark:text-[#ffb4bd]">
                      {d.discrepancy > 0 ? `+${d.discrepancy}` : d.discrepancy}
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-500">{new Date(d.lastVerified).toLocaleString()}</td>
                  </tr>
                ))}
              </Table>
            )}
          </>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {writable && (
            <Button onClick={() => void triggerFullVerify()} disabled={verifying}>
              {verifying ? 'Verifying & Raising Alerts…' : 'Verify & Flag Discrepancies'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function FraudAlertModal({
  alert,
  writable,
  onClose,
  onSaved,
}: {
  alert: FraudAlert;
  writable: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [status, setStatus] = useState<string>(alert.status);
  const [resolution, setResolution] = useState('');
  const [freezeUser, setFreezeUser] = useState(false);
  const [suspendUser, setSuspendUser] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/v1/admin/enterprise/security/fraud-alerts/${encodeURIComponent(alert.id)}`, {
        method: 'PATCH',
        json: {
          status,
          resolution: resolution.trim() || null,
          freezeUser,
          suspendUser,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Fraud Alert · ${alert.type.replace(/_/g, ' ')}`} wide>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-3">
          <div>
            <span className="text-xs text-slate-500">User ID</span>
            <p className="font-mono text-xs font-semibold">{alert.userId}</p>
          </div>
          <div>
            <span className="text-xs text-slate-500">Severity</span>
            <p className="mt-0.5">
              <Badge tone={alert.severity === 'critical' || alert.severity === 'high' ? 'red' : 'amber'}>
                {alert.severity}
              </Badge>
            </p>
          </div>
          <div>
            <span className="text-xs text-slate-500">Detected</span>
            <p className="text-xs">{new Date(alert.createdAt).toLocaleString()}</p>
          </div>
        </div>

        <p className="text-sm">{alert.description}</p>

        {alert.evidence && (
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">Evidence Snapshot</p>
            <pre className="max-h-40 overflow-auto rounded-xl bg-slate-100 p-3 font-mono text-xs dark:bg-slate-900">
              {JSON.stringify(alert.evidence, null, 2)}
            </pre>
          </div>
        )}

        {writable && (
          <>
            <Field label="Alert Status">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="open">Open</option>
                <option value="investigating">Investigating</option>
                <option value="confirmed_fraud">Confirmed Fraud</option>
                <option value="false_positive">False Positive</option>
                <option value="resolved">Resolved</option>
              </Select>
            </Field>
            <Field label="Resolution / Investigation Notes">
              <Textarea value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={1000} />
            </Field>
            <div className="flex flex-wrap gap-6 rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-800 dark:bg-[#44242c]/60">
              <Toggle checked={freezeUser} onChange={setFreezeUser} label="Freeze user's coin wallet" />
              <Toggle checked={suspendUser} onChange={setSuspendUser} label="Suspend user account & revoke tokens" />
            </div>
          </>
        )}

        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          {writable && (
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Update Alert'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
