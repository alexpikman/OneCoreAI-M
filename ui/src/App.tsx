import type { ReactNode } from 'react';
import { ControlShell } from './components/ControlShell';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import { Architecture } from './pages/Architecture';
import { Capabilities } from './pages/Capabilities';
import { Communication } from './pages/Communication';
import { Events } from './pages/Events';
import { HubMonitor } from './pages/HubMonitor';
import { LogsDiagnostics } from './pages/LogsDiagnostics';
import { Modules } from './pages/Modules';
import { Overview } from './pages/Overview';
import { Processes } from './pages/Processes';
import { Projects } from './pages/Projects';

function ActiveControlView(): ReactNode {
  const { tab } = usePlatform();

  switch (tab) {
    case 'overview':
      return <Overview />;
    case 'architecture':
      return <Architecture />;
    case 'processes':
      return <Processes />;
    case 'modules':
      return <Modules />;
    case 'capabilities':
      return <Capabilities />;
    case 'communication':
      return <Communication />;
    case 'hub':
      return <HubMonitor />;
    case 'events':
      return <Events />;
    case 'logs':
      return <LogsDiagnostics />;
    case 'projects':
      return <Projects />;
    default:
      return <Overview />;
  }
}

export function App(): ReactNode {
  return (
    <PlatformProvider>
      <ControlShell>
        <ActiveControlView />
      </ControlShell>
    </PlatformProvider>
  );
}
