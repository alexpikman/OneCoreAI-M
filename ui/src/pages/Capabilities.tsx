import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { CapabilityCard } from '../components/CapabilityCard';
import { CapabilityInvoke } from '../components/CapabilityInvoke';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatMs } from '../utils/format';

export function Capabilities(): ReactNode {
  const {
    capabilities,
    health,
    policyEnforced,
    policyConfigured,
    focus,
    setFocus,
    navigateTo,
    refresh,
  } = usePlatform();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [selectedAddress, setSelectedAddress] = useState<string>(focus.capabilityAddress ?? '');

  useEffect(() => {
    if (focus.capabilityAddress) {
      setSelectedAddress(focus.capabilityAddress);
    }
  }, [focus.capabilityAddress]);

  useEffect(() => {
    if (!selectedAddress && capabilities.length > 0) {
      setSelectedAddress(capabilities[0]!.address);
    }
  }, [capabilities, selectedAddress]);

  const providers = useMemo(() => {
    const set = new Set<string>();
    for (const c of capabilities) set.add(c.providerModule);
    return [...set].sort();
  }, [capabilities]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return capabilities.filter((cap) => {
      const matchesQ =
        !q ||
        cap.address.toLowerCase().includes(q) ||
        cap.providerModule.toLowerCase().includes(q) ||
        cap.contract.toLowerCase().includes(q);
      const matchesStatus = !statusFilter || cap.status === statusFilter;
      const matchesProvider = !providerFilter || cap.providerModule === providerFilter;
      return matchesQ && matchesStatus && matchesProvider;
    });
  }, [capabilities, search, statusFilter, providerFilter]);

  const selectedCap = useMemo(
    () => capabilities.find((c) => c.address === selectedAddress) ?? null,
    [capabilities, selectedAddress],
  );

  const ownerHealth = useMemo(() => {
    if (!selectedCap) return null;
    return health?.modules.find((m) => m.moduleId === selectedCap.providerModule) ?? null;
  }, [health, selectedCap]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Реестр возможностей (Capability Explorer)
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Все контракты платформы, доступность, провайдеры и ручной вызов через{' '}
            <span className="font-mono-tabular">POST /api/capabilities/invoke</span>
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono-tabular">
          <span className="text-[var(--text-muted)]">PolicyGate:</span>
          <StateBadge
            state={policyEnforced ? 'Implemented' : policyConfigured ? 'Loaded' : 'Unavailable'}
            label={
              policyEnforced === true
                ? 'Enforced'
                : policyConfigured
                  ? 'Configured (off)'
                  : 'Disabled'
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
        <aside className="space-y-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по адресу, модулю, контракту…"
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Фильтр по статусу"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="">Все статусы</option>
              <option value="active">active</option>
              <option value="degraded">degraded</option>
              <option value="unavailable">unavailable</option>
            </select>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              aria-label="Фильтр по модулю"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="">Все провайдеры</option>
              {providers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-0.5">
            {filtered.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Совпадений нет.
              </div>
            ) : (
              filtered.map((cap) => (
                <CapabilityCard
                  key={cap.address}
                  capability={cap}
                  selected={selectedAddress === cap.address}
                  onSelect={() => {
                    setSelectedAddress(cap.address);
                    setFocus({ capabilityAddress: cap.address });
                  }}
                />
              ))
            )}
          </div>
        </aside>

        <div className="space-y-4 min-w-0">
          {selectedCap && (
            <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-semibold font-mono-tabular text-[var(--text)]">
                      {selectedCap.address}
                    </h2>
                    <StateBadge
                      state={
                        selectedCap.status === 'active'
                          ? 'Running'
                          : selectedCap.status === 'degraded'
                            ? 'Degraded'
                            : 'Unavailable'
                      }
                      label={selectedCap.status}
                    />
                  </div>
                  <div className="text-xs font-mono-tabular text-[var(--text-muted)] mt-1">
                    Контракт: {selectedCap.contract}
                    {selectedCap.version ? ` · v${selectedCap.version}` : ''}
                  </div>
                  {selectedCap.reason && (
                    <div className="text-xs text-[var(--warn)] mt-1">Причина: {selectedCap.reason}</div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigateTo('modules', { moduleId: selectedCap.providerModule })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                >
                  Модуль: {selectedCap.providerModule}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {ownerHealth && (
                <div className="pt-2.5 border-t border-[var(--border)] grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Вызовы модуля-провайдера</div>
                    <div className="font-mono-tabular font-semibold text-[var(--text)]">
                      {ownerHealth.metrics.invocations}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Ошибки модуля</div>
                    <div className="font-mono-tabular font-semibold text-[var(--text)]">
                      {ownerHealth.metrics.errors}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Ср. задержка модуля</div>
                    <div className="font-mono-tabular font-semibold text-[var(--text)]">
                      {formatMs(ownerHealth.metrics.avgLatencyMs)}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          <CapabilityInvoke
            capabilities={capabilities}
            selectedAddress={selectedAddress}
            onAddressChange={(addr) => {
              setSelectedAddress(addr);
              setFocus({ capabilityAddress: addr });
            }}
            onAfterInvoke={(address) => {
              if (address === 'journal.record@1' || address) {
                refresh();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
