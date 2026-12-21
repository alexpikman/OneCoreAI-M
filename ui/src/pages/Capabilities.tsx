import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { CapabilityEntry } from '../api/capabilities';
import { CapabilityCard } from '../components/CapabilityCard';
import { CapabilityInvoke } from '../components/CapabilityInvoke';

interface CapabilitiesProps {
  capabilities: CapabilityEntry[];
  initialAddress?: string;
  onAfterInvoke?: (address: string) => void;
}

export function Capabilities({ capabilities, initialAddress, onAfterInvoke }: CapabilitiesProps): ReactNode {
  const [search, setSearch] = useState('');
  const [selectedAddress, setSelectedAddress] = useState<string>(initialAddress ?? '');

  useEffect(() => {
    if (initialAddress) {
      setSelectedAddress(initialAddress);
    }
  }, [initialAddress]);

  useEffect(() => {
    if (!selectedAddress && capabilities.length > 0) {
      setSelectedAddress(capabilities[0]!.address);
    }
  }, [capabilities, selectedAddress]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return capabilities;
    return capabilities.filter(
      (cap) =>
        cap.address.toLowerCase().includes(q) ||
        cap.providerModule.toLowerCase().includes(q) ||
        cap.contract.toLowerCase().includes(q),
    );
  }, [capabilities, search]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">Возможности</h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">
          Реестр контрактов и ручной вызов возможностей через <span className="font-mono-tabular">POST /api/capabilities/invoke</span>
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
        <aside className="space-y-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по адресу или модулю…"
              className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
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
                  onSelect={() => setSelectedAddress(cap.address)}
                />
              ))
            )}
          </div>
        </aside>

        <CapabilityInvoke
          capabilities={capabilities}
          selectedAddress={selectedAddress}
          onAddressChange={setSelectedAddress}
          onAfterInvoke={onAfterInvoke}
        />
      </div>
    </div>
  );
}
