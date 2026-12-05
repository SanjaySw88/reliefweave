import { ArrowRight, ClipboardPlus, LayoutGrid, PackageCheck, UserCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DashboardShell,
  type DashboardNavItem,
} from '../../components/navigation/DashboardShell';
import { useAuth } from '../../hooks/useAuth';
import { BeneficiaryDeliveriesView } from './BeneficiaryDeliveriesView';
import { BeneficiaryProfileView } from './BeneficiaryProfileView';
import { BeneficiaryRequestsView } from './BeneficiaryRequestsView';

const BENEFICIARY_NAV_ITEMS: readonly DashboardNavItem[] = [
  {
    label: 'Overview',
    to: '/beneficiary',
    description:
      'Review your verified beneficiary identity and access active household relief requests and delivery tracking.',
    Icon: LayoutGrid,
  },
  {
    label: 'Relief Requests',
    to: '/beneficiary/requests',
    description:
      'Submit multi-step household relief requests and track approval status.',
    Icon: ClipboardPlus,
  },
  {
    label: 'Allocated Supplies',
    to: '/beneficiary/allocations',
    description:
      'Track assigned relief supplies from dispatch through out-for-delivery and final delivery confirmation.',
    Icon: PackageCheck,
  },
  {
    label: 'My Profile',
    to: '/beneficiary/profile',
    description:
      'Review your verified beneficiary code and update your contact phone and household delivery address.',
    Icon: UserCircle,
  },
] as const;

function BeneficiaryOverviewPanel() {
  const { state } = useAuth();
  const profile = state.profile;
  const record = state.beneficiaryRecord;

  return (
    <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-rw-border pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-rw-highlight">Beneficiary Workspace</p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
            Welcome, {profile?.full_name ?? 'Beneficiary'}
          </h2>
          <p className="text-base sm:text-sm text-rw-text-secondary">
            Submit a relief request for your household, review approval status, or track assigned supply deliveries.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/beneficiary/requests"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Open Relief Requests</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            to="/beneficiary/allocations"
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface-secondary px-4 text-base sm:text-sm font-semibold text-rw-text hover:bg-rw-bg whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <span>Track Deliveries</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
        <div>
          <p className="text-xs text-rw-text-secondary">Beneficiary Code</p>
          <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
            {record?.beneficiary_code ?? 'Pending provisioning'}
          </p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Registered Location</p>
          <p className="font-medium text-rw-text mt-0.5 break-words">
            {record ? [record.city, record.state].filter(Boolean).join(', ') || record.address : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-rw-text-secondary">Account Email</p>
          <p className="font-medium text-rw-text mt-0.5 break-all">{profile?.email ?? '—'}</p>
        </div>
      </div>
    </section>
  );
}

export function BeneficiaryDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Beneficiary Portal"
      navItems={BENEFICIARY_NAV_ITEMS}
      renderContent={(activePath) => {
        if (activePath === '/beneficiary') {
          return <BeneficiaryOverviewPanel />;
        }
        if (activePath === '/beneficiary/requests') {
          return <BeneficiaryRequestsView />;
        }
        if (activePath === '/beneficiary/allocations') {
          return <BeneficiaryDeliveriesView />;
        }
        if (activePath === '/beneficiary/profile') {
          return <BeneficiaryProfileView />;
        }
        return null;
      }}
    />
  );
}
