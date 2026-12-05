import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, User, X, type LucideIcon } from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo';
import { ThemeSwitcher } from '../common/ThemeSwitcher';
import { NotificationMenu } from '../notifications/NotificationMenu';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_LABELS } from '../../utils/roles';

export interface DashboardNavItem {
  label: string;
  to: string;
  description: string;
  Icon: LucideIcon;
}

interface DashboardShellProps {
  portalTitle: string;
  navItems: readonly DashboardNavItem[];
  renderContent?: (activePath: string) => ReactNode;
}

export function DashboardShell({ portalTitle, navItems, renderContent }: DashboardShellProps) {
  const { state, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const profile = state.profile;
  const activeItem =
    navItems.find((item) => item.to === location.pathname) ?? navItems[0];
  const customContent = renderContent ? renderContent(activeItem.to) : null;

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const handleSignOut = async () => {
    setDrawerOpen(false);
    setAccountMenuOpen(false);
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-dvh w-full bg-rw-bg text-rw-text flex overflow-x-clip">
      {/* Desktop sticky full-height sidebar (>= 1024px): account & Sign out always visible */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh border-r border-rw-border bg-rw-sidebar"
      >
        <div className="flex h-16 shrink-0 items-center px-5 border-b border-rw-border">
          <BrandLogo compact />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
          {navItems.map((item) => {
            const isActive = item.to === activeItem.to;
            const Icon = item.Icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 min-h-[44px] text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                  isActive
                    ? 'bg-rw-surface-secondary text-rw-text border border-rw-border'
                    : 'text-rw-text-secondary hover:text-rw-text hover:bg-rw-surface-secondary/60 border border-transparent'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-rw-accent' : 'text-rw-text-secondary'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-rw-border bg-rw-sidebar p-4 space-y-3">
          {profile && (
            <div className="min-w-0 px-1 space-y-0.5">
              <p className="text-sm font-semibold text-rw-text truncate">{profile.full_name}</p>
              <p className="text-xs font-medium text-rw-highlight truncate">
                {ROLE_LABELS[profile.role]}
              </p>
              <p className="text-xs text-rw-text-secondary truncate" title={profile.email}>
                {profile.email}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3 py-2 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Phone & Tablet collapsible sidebar drawer (< 1024px) with pinned bottom account/logout */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            aria-label="Mobile and tablet navigation"
            className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-rw-sidebar border-r border-rw-border h-dvh"
          >
            <div className="flex h-16 shrink-0 items-center justify-between px-4 border-b border-rw-border">
              <BrandLogo compact />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-rw-text-secondary hover:text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const isActive = item.to === activeItem.to;
                const Icon = item.Icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 min-h-[44px] text-base sm:text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                      isActive
                        ? 'bg-rw-surface-secondary text-rw-text border border-rw-border'
                        : 'text-rw-text-secondary hover:text-rw-text hover:bg-rw-surface-secondary/60 border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-rw-accent' : 'text-rw-text-secondary'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="shrink-0 border-t border-rw-border bg-rw-sidebar p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-rw-text-secondary">Theme</span>
                <ThemeSwitcher compact />
              </div>

              {profile && (
                <div className="min-w-0 pt-2 border-t border-rw-border space-y-0.5">
                  <p className="text-sm font-semibold text-rw-text truncate">{profile.full_name}</p>
                  <p className="text-xs font-medium text-rw-highlight truncate">
                    {ROLE_LABELS[profile.role]}
                  </p>
                  <p className="text-xs text-rw-text-secondary truncate" title={profile.email}>
                    {profile.email}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3 py-2 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main full-width viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-rw-border bg-rw-surface px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <p className="hidden sm:block text-xs text-rw-text-secondary truncate">
                {portalTitle} / {activeItem.label}
              </p>
              <h1 className="font-heading text-base sm:text-lg font-semibold text-rw-text truncate">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationMenu />

            {/* Theme switcher: full on tablet+, compact icons in drawer on phones to prevent crowding */}
            <div className="hidden sm:block">
              <ThemeSwitcher />
            </div>

            {/* Sticky Top Header Account & Sign Out Menu (Phone & Tablet < 1024px) */}
            {profile && (
              <div ref={accountMenuRef} className="relative lg:hidden">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Account and sign out menu"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rw-border bg-rw-surface px-2.5 sm:px-3 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                >
                  <User className="h-4 w-4 text-rw-accent shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline max-w-[120px] truncate">
                    {profile.full_name}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-rw-text-secondary shrink-0" aria-hidden="true" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Account details and sign out"
                    className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-rw-border bg-rw-surface shadow-lg z-50 p-4 space-y-3"
                  >
                    <div className="space-y-0.5 border-b border-rw-border pb-3">
                      <p className="text-sm font-semibold text-rw-text break-words">
                        {profile.full_name}
                      </p>
                      <p className="text-xs font-medium text-rw-highlight">
                        {ROLE_LABELS[profile.role]}
                      </p>
                      <p className="text-xs text-rw-text-secondary break-all">{profile.email}</p>
                    </div>

                    <div className="sm:hidden flex items-center justify-between gap-2 pb-2 border-b border-rw-border">
                      <span className="text-xs font-medium text-rw-text-secondary">Theme</span>
                      <ThemeSwitcher compact />
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface-secondary px-3 text-sm font-medium text-rw-text hover:bg-rw-bg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-6 lg:py-8">
          {customContent ? (
            <div className="w-full space-y-6">{customContent}</div>
          ) : (
            <div className="w-full max-w-4xl space-y-6">
              <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-8 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-rw-surface-secondary text-rw-accent border border-rw-border">
                    <activeItem.Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-rw-highlight">Workspace Shell</p>
                    <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
                      Coming in next stage
                    </h2>
                  </div>
                </div>

                <p className="text-base text-rw-text-secondary leading-relaxed max-w-2xl">
                  {activeItem.description}
                </p>

                {profile && (
                  <div className="pt-4 border-t border-rw-border grid grid-cols-1 sm:grid-cols-2 gap-4 text-base sm:text-sm">
                    <div>
                      <p className="text-xs text-rw-text-secondary">Signed in as</p>
                      <p className="font-medium text-rw-text mt-0.5 break-words">
                        {profile.full_name}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-rw-text-secondary">Verified role</p>
                      <p className="font-medium text-rw-text mt-0.5">
                        {ROLE_LABELS[profile.role]}
                      </p>
                    </div>
                    {profile.role === 'provider' && (
                      <div>
                        <p className="text-xs text-rw-text-secondary">Provider code</p>
                        <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
                          {state.providerRecord?.provider_code ?? 'Pending provisioning'}
                        </p>
                      </div>
                    )}
                    {profile.role === 'beneficiary' && (
                      <div>
                        <p className="text-xs text-rw-text-secondary">Beneficiary code</p>
                        <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
                          {state.beneficiaryRecord?.beneficiary_code ?? 'Pending provisioning'}
                        </p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs text-rw-text-secondary">Email</p>
                      <p className="font-medium text-rw-text mt-0.5 break-all">{profile.email}</p>
                    </div>
                    {profile.organisation_name && (
                      <div>
                        <p className="text-xs text-rw-text-secondary">Organisation</p>
                        <p className="font-medium text-rw-text mt-0.5 break-words">
                          {profile.organisation_name}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
