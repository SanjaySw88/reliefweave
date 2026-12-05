import { CheckCircle2, Clock, PackageCheck, Truck } from 'lucide-react';
import type { DeliveryEventView, DeliveryStatus } from '../../types/stage5';

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  scheduled: 'Scheduled',
  collection_pending: 'Collection Pending',
  dispatched: 'Dispatched',
  in_transit: 'In Transit',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const STEPS: ReadonlyArray<{
  key: 'dispatched' | 'out_for_delivery' | 'delivered';
  label: string;
}> = [
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(status: DeliveryStatus): number {
  if (status === 'delivered') return 2;
  if (status === 'out_for_delivery') return 1;
  if (status === 'dispatched' || status === 'in_transit') return 0;
  return -1;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DeliveryStatusLabel({ status }: { status: DeliveryStatus }) {
  if (status === 'delivered') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-success whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Delivered</span>
      </span>
    );
  }
  if (status === 'out_for_delivery') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-highlight whitespace-nowrap">
        <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Out for Delivery</span>
      </span>
    );
  }
  if (status === 'dispatched') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-accent whitespace-nowrap">
        <PackageCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Dispatched</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rw-text-secondary whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{DELIVERY_STATUS_LABELS[status] ?? status}</span>
    </span>
  );
}

export function DeliveryProgressStepper({ status }: { status: DeliveryStatus }) {
  const activeIndex = getStepIndex(status);

  return (
    <ol
      aria-label="Delivery progress"
      className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-rw-border"
    >
      {STEPS.map((step, index) => {
        const isReached = index <= activeIndex;
        const isCurrent = index === activeIndex;
        return (
          <li key={step.key} className="space-y-1.5 min-w-0">
            <div
              className={`h-1.5 w-full rounded-full ${
                isReached ? 'bg-rw-accent' : 'bg-rw-border'
              }`}
            />
            <div className="flex items-center gap-1.5 text-xs">
              <span
                className={`font-mono tabular-nums ${
                  isReached ? 'text-rw-accent font-semibold' : 'text-rw-text-secondary'
                }`}
              >
                0{index + 1}
              </span>
              <span
                className={`truncate ${
                  isCurrent
                    ? 'font-semibold text-rw-text'
                    : isReached
                      ? 'font-medium text-rw-text'
                      : 'text-rw-text-secondary'
                }`}
              >
                {step.label}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function DeliveryEventTimeline({ events }: { events: DeliveryEventView[] }) {
  if (events.length === 0) {
    return (
      <p className="text-xs text-rw-text-secondary py-2">
        No delivery events have been logged yet.
      </p>
    );
  }

  return (
    <ol className="divide-y divide-rw-border border-t border-rw-border pt-2">
      {events.map((ev) => (
        <li key={ev.id} className="py-2.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-rw-text capitalize">
                {ev.event_status.replace(/_/g, ' ')}
              </span>
              <span aria-hidden="true" className="text-rw-text-secondary">
                ·
              </span>
              <span className="text-rw-text-secondary">Recorded by {ev.recorded_by_name}</span>
            </div>
            {ev.event_notes && (
              <p className="text-xs text-rw-text-secondary leading-relaxed break-words">
                {ev.event_notes}
              </p>
            )}
          </div>
          <span className="text-xs font-mono tabular-nums text-rw-text-secondary whitespace-nowrap shrink-0">
            {formatDateTime(ev.recorded_at)}
          </span>
        </li>
      ))}
    </ol>
  );
}
