import {
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  GitFork,
  LayoutGrid,
  Sigma,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DashboardShell,
  type DashboardNavItem,
} from '../../components/navigation/DashboardShell';
import { useAuth } from '../../hooks/useAuth';
import { AdminAllocationsView } from './AdminAllocationsView';
import { AdminAnalyticsView } from './AdminAnalyticsView';
import { AdminBeneficiariesView } from './AdminBeneficiariesView';
import { AdminDeliveriesView } from './AdminDeliveriesView';
import { AdminInventoryView } from './AdminInventoryView';
import { AdminMathematicsView } from './AdminMathematicsView';
import { AdminOperationsView } from './AdminOperationsView';
import { AdminProvidersView } from './AdminProvidersView';
import { AdminRequestsView } from './AdminRequestsView';

const ADMIN_NAV_ITEMS: readonly DashboardNavItem[] = [
  {
    label: 'Overview',
    to: '/admin',
    description:
      'Review your administrator account and open active relief request review, allocation, delivery tracking, analytics, and mathematical explorer workflows.',
    Icon: LayoutGrid,
  },
  {
    label: 'Relief Requests',
    to: '/admin/requests',
    description:
      'Review beneficiary relief requests, adjust approved item quantities, and record approval or rejection decisions.',
    Icon: ClipboardCheck,
  },
  {
    label: 'Allocations',
    to: '/admin/allocations',
    description:
      'Compute proportional allocations, reserve provider stock, and manage multi-provider orders and handovers.',
    Icon: GitFork,
  },
  {
    label: 'Deliveries',
    to: '/admin/deliveries',
    description:
      'Track dispatched orders, out-for-delivery shipments, completed deliveries, and full delivery event timelines.',
    Icon: Truck,
  },
  {
    label: 'Analytics',
    to: '/admin/analytics',
    description:
      'Monitor real-time fulfillment metrics, resource supply vs demand coverage, provider output, and recent audit logs.',
    Icon: BarChart3,
  },
  {
    label: 'Mathematics',
    to: '/admin/mathematics',
    description:
      'Explore Ramanujan integer partitions, congruences, and candidate relief kit combinations independently of allocation.',
    Icon: Sigma,
  },
  {
    label: 'Operations',
    to: '/admin/operations',
    description:
      'Live counts across relief requests, allocations pending confirmation, orders, and transfers awaiting handover or receipt.',
    Icon: ClipboardList,
  },
  {
    label: 'Beneficiaries',
    to: '/admin/beneficiaries',
    description:
      'Review registered beneficiaries, manage verification statuses, and inspect contact info and request counts.',
    Icon: Users,
  },
  {
    label: 'Providers',
    to: '/admin/providers',
    description:
      'Manage provider verification and availability statuses while reviewing live stock totals.',
    Icon: UserCheck,
  },
  {
    label: 'Inventory',
    to: '/admin/inventory',
    description:
      'Read-only network inventory table across all providers with per-resource totals and filters.',
    Icon: Boxes,
  },
] as const;

function AdminOverviewPanel() {
  const { state } = useAuth();
  const profile = state.profile;

  return (
    <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-rw-border pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-rw-highlight">Administrator Workspace</p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
            Welcome, {profile?.full_name ?? 'Administrator'}
          </h2>
          <p className="text-base sm:text-sm text-rw-text-secondary">
            Review submitted beneficiary relief requests, run proportional allocations, monitor field deliveries, review operational analytics, or explore kit combinations.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/admin/requests"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Relief Requests</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/admin/allocations"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface-secondary px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-bg whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Allocations &amp; Orders</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/admin/deliveries"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-surface-secondary whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Deliveries</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/admin/analytics"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-surface-secondary whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Analytics</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
        <div>
          <p className="text-xs text-rw-text-secondary">Verified Role</p>
          <p className="font-medium text-rw-text mt-0.5">Administrator</p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Account Email</p>
          <p className="font-medium text-rw-text mt-0.5 break-all">{profile?.email ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Active Modules</p>
          <p className="font-medium text-rw-text mt-0.5">
            Requests · Allocations · Deliveries · Analytics · Mathematics
          </p>
        </div>
      </div>
    </section>
  );
}

export function AdminDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Administrator Portal"
      navItems={ADMIN_NAV_ITEMS}
      renderContent={(activePath) => {
        if (activePath === '/admin') {
          return <AdminOverviewPanel />;
        }
        if (activePath === '/admin/requests') {
          return <AdminRequestsView />;
        }
        if (activePath === '/admin/allocations') {
          return <AdminAllocationsView />;
        }
        if (activePath === '/admin/deliveries') {
          return <AdminDeliveriesView />;
        }
        if (activePath === '/admin/analytics') {
          return <AdminAnalyticsView />;
        }
        if (activePath === '/admin/mathematics') {
          return <AdminMathematicsView />;
        }
        if (activePath === '/admin/operations') {
          return <AdminOperationsView />;
        }
        if (activePath === '/admin/beneficiaries') {
          return <AdminBeneficiariesView />;
        }
        if (activePath === '/admin/providers') {
          return <AdminProvidersView />;
        }
        if (activePath === '/admin/inventory') {
          return <AdminInventoryView />;
        }
        return null;
      }}
    />
  );
}
