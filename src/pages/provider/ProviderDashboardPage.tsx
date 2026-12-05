import { ArrowRight, Boxes, HandHeart, LayoutGrid, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DashboardShell,
  type DashboardNavItem,
} from '../../components/navigation/DashboardShell';
import { useAuth } from '../../hooks/useAuth';
import { ProviderContributionsView } from './ProviderContributionsView';
import { ProviderDeliveriesView } from './ProviderDeliveriesView';
import { ProviderInventoryView } from './ProviderInventoryView';

const PROVIDER_NAV_ITEMS: readonly DashboardNavItem[] = [
  {
    label: 'Overview',
    to: '/provider',
    description:
      'Review your verified provider identity, manage supply stock, confirm handovers, and dispatch deliveries.',
    Icon: LayoutGrid,
  },
  {
    label: 'My Inventory',
    to: '/provider/inventory',
    description:
      'Track total, reserved, and available supply stock and record incoming stock transactions.',
    Icon: Boxes,
  },
  {
    label: 'Contributions',
    to: '/provider/contributions',
    description:
      'Confirm outgoing stock handovers to lead providers and verify incoming receipts as a lead provider.',
    Icon: HandHeart,
  },
  {
    label: 'Deliveries',
    to: '/provider/deliveries',
    description:
      'Dispatch ready orders as Lead Provider and track status updates through final delivery confirmation.',
    Icon: Truck,
  },
] as const;

function ProviderOverviewPanel() {
  const { state } = useAuth();
  const profile = state.profile;
  const record = state.providerRecord;

  return (
    <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-rw-border pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-rw-highlight">Provider Workspace</p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
            Welcome, {profile?.full_name ?? 'Provider'}
          </h2>
          <p className="text-base sm:text-sm text-rw-text-secondary">
            Manage available relief supply stock, confirm outgoing order handovers, record lead-provider receipts, and dispatch completed orders.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/provider/inventory"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Manage Inventory</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/provider/contributions"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface-secondary px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-bg whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Handovers &amp; Receipts</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/provider/deliveries"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-surface-secondary whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Deliveries</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
        <div>
          <p className="text-xs text-rw-text-secondary">Provider Code</p>
          <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
            {record?.provider_code ?? 'Pending provisioning'}
          </p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Organisation</p>
          <p className="font-medium text-rw-text mt-0.5 break-words">
            {record?.organisation_name || profile?.organisation_name || 'Individual Provider'}
          </p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Location</p>
          <p className="font-medium text-rw-text mt-0.5 break-words">
            {record ? [record.city, record.state].filter(Boolean).join(', ') || record.address : '—'}
          </p>
        </div>
      </div>
    </section>
  );
}

export function ProviderDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Provider Portal"
      navItems={PROVIDER_NAV_ITEMS}
      renderContent={(activePath) => {
        if (activePath === '/provider') {
          return <ProviderOverviewPanel />;
        }
        if (activePath === '/provider/inventory') {
          return <ProviderInventoryView />;
        }
        if (activePath === '/provider/contributions') {
          return <ProviderContributionsView />;
        }
        if (activePath === '/provider/deliveries') {
          return <ProviderDeliveriesView />;
        }
        return null;
      }}
    />
  );
}
