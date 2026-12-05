import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  DeliveryEventView,
  DeliveryItemSummary,
  DeliveryStatus,
  DeliveryView,
  ReadyForDispatchOrderView,
  Stage5OrderStatus,
} from '../../src/types/stage5.ts';

export interface RawDeliveryRow {
  id: string;
  delivery_code: string;
  order_id: string;
  beneficiary_id: string;
  lead_provider_id: string | null;
  delivery_status: DeliveryStatus;
  destination_address: string;
  dispatched_at: string | null;
  delivered_at: string | null;
  delivery_notes: string | null;
  recipient_confirmation_notes: string | null;
  created_at: string;
}

export interface RawOrderRow {
  id: string;
  order_code: string;
  allocation_id: string;
  request_id: string;
  beneficiary_id: string;
  lead_provider_id: string | null;
  order_status: Stage5OrderStatus;
  delivery_address: string;
  created_at: string;
}

interface RawRequestRow {
  id: string;
  request_code: string;
  request_status: string;
}

interface RawBeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
}

interface RawProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
}

interface RawAllocationItemRow {
  allocation_id: string;
  resource_id: string;
  allocated_quantity: number;
  unit: string;
  item_status: string;
}

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
}

interface RawDeliveryEventRow {
  id: string;
  delivery_id: string;
  event_status: string;
  event_notes: string | null;
  recorded_by: string | null;
  recorded_at: string;
}

interface RawProfileRow {
  id: string;
  full_name: string;
}

export async function hydrateDeliveries(
  client: SupabaseClient,
  deliveries: RawDeliveryRow[]
): Promise<DeliveryView[]> {
  if (deliveries.length === 0) {
    return [];
  }

  const deliveryIds = deliveries.map((d) => d.id);
  const orderIds = Array.from(new Set(deliveries.map((d) => d.order_id)));
  const beneficiaryIds = Array.from(new Set(deliveries.map((d) => d.beneficiary_id)));

  const [{ data: rawOrders }, { data: rawEvents }] = await Promise.all([
    client
      .from('orders')
      .select(
        'id, order_code, allocation_id, request_id, beneficiary_id, lead_provider_id, order_status, delivery_address, created_at'
      )
      .in('id', orderIds),
    client
      .from('delivery_events')
      .select('id, delivery_id, event_status, event_notes, recorded_by, recorded_at')
      .in('delivery_id', deliveryIds)
      .order('recorded_at', { ascending: true }),
  ]);

  const orders = (rawOrders ?? []) as RawOrderRow[];
  const events = (rawEvents ?? []) as RawDeliveryEventRow[];

  const requestIds = Array.from(new Set(orders.map((o) => o.request_id)));
  const allocationIds = Array.from(new Set(orders.map((o) => o.allocation_id)));
  const providerIds = Array.from(
    new Set(
      [
        ...deliveries.map((d) => d.lead_provider_id),
        ...orders.map((o) => o.lead_provider_id),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: rawRequests }, { data: rawBeneficiaries }, { data: rawProviders }, { data: rawAllocItems }] =
    await Promise.all([
      requestIds.length > 0
        ? client
            .from('relief_requests')
            .select('id, request_code, request_status')
            .in('id', requestIds)
        : Promise.resolve({ data: [] }),
      beneficiaryIds.length > 0
        ? client
            .from('beneficiaries')
            .select('id, user_id, beneficiary_code')
            .in('id', beneficiaryIds)
        : Promise.resolve({ data: [] }),
      providerIds.length > 0
        ? client
            .from('providers')
            .select('id, user_id, provider_code, organisation_name')
            .in('id', providerIds)
        : Promise.resolve({ data: [] }),
      allocationIds.length > 0
        ? client
            .from('allocation_items')
            .select('allocation_id, resource_id, allocated_quantity, unit, item_status')
            .in('allocation_id', allocationIds)
        : Promise.resolve({ data: [] }),
    ]);

  const requests = (rawRequests ?? []) as RawRequestRow[];
  const beneficiaries = (rawBeneficiaries ?? []) as RawBeneficiaryRow[];
  const providers = (rawProviders ?? []) as RawProviderRow[];
  const allocItems = (rawAllocItems ?? []) as RawAllocationItemRow[];

  const resourceIds = Array.from(new Set(allocItems.map((i) => i.resource_id)));
  const profileIds = Array.from(
    new Set(
      [
        ...beneficiaries.map((b) => b.user_id),
        ...providers.map((p) => p.user_id),
        ...events.map((e) => e.recorded_by),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: rawResources }, { data: rawProfiles }] = await Promise.all([
    resourceIds.length > 0
      ? client
          .from('resources')
          .select('id, resource_code, resource_name, unit')
          .in('id', resourceIds)
      : Promise.resolve({ data: [] }),
    profileIds.length > 0
      ? client.from('profiles').select('id, full_name').in('id', profileIds)
      : Promise.resolve({ data: [] }),
  ]);

  const orderMap = new Map(orders.map((o) => [o.id, o]));
  const requestMap = new Map(requests.map((r) => [r.id, r]));
  const beneficiaryMap = new Map(beneficiaries.map((b) => [b.id, b]));
  const providerMap = new Map(providers.map((p) => [p.id, p]));
  const resourceMap = new Map(((rawResources ?? []) as RawResourceRow[]).map((r) => [r.id, r]));
  const profileMap = new Map(((rawProfiles ?? []) as RawProfileRow[]).map((p) => [p.id, p.full_name]));

  // Aggregate allocation items by allocation_id + resource_id
  const itemsByAllocation = new Map<string, DeliveryItemSummary[]>();
  for (const item of allocItems) {
    if (item.item_status === 'cancelled') continue;
    const list = itemsByAllocation.get(item.allocation_id) ?? [];
    const existing = list.find((entry) => entry.resource_id === item.resource_id);
    if (existing) {
      existing.quantity += item.allocated_quantity;
    } else {
      const resMeta = resourceMap.get(item.resource_id);
      list.push({
        resource_id: item.resource_id,
        resource_code: resMeta?.resource_code ?? '',
        resource_name: resMeta?.resource_name ?? 'Relief Item',
        unit: resMeta?.unit ?? item.unit,
        quantity: item.allocated_quantity,
      });
    }
    itemsByAllocation.set(item.allocation_id, list);
  }

  // Group events by delivery_id
  const eventsByDelivery = new Map<string, DeliveryEventView[]>();
  for (const ev of events) {
    const list = eventsByDelivery.get(ev.delivery_id) ?? [];
    list.push({
      id: ev.id,
      delivery_id: ev.delivery_id,
      event_status: ev.event_status,
      event_notes: ev.event_notes,
      recorded_by: ev.recorded_by,
      recorded_by_name: ev.recorded_by ? profileMap.get(ev.recorded_by) ?? 'Coordinator' : 'System',
      recorded_at: ev.recorded_at,
    });
    eventsByDelivery.set(ev.delivery_id, list);
  }

  return deliveries.map((d) => {
    const order = orderMap.get(d.order_id);
    const reqRow = order ? requestMap.get(order.request_id) : undefined;
    const ben = beneficiaryMap.get(d.beneficiary_id);
    const leadId = d.lead_provider_id ?? order?.lead_provider_id ?? null;
    const prv = leadId ? providerMap.get(leadId) : undefined;

    return {
      id: d.id,
      delivery_code: d.delivery_code,
      order_id: d.order_id,
      order_code: order?.order_code ?? '',
      order_status: order?.order_status ?? 'ready_for_dispatch',
      request_id: order?.request_id ?? '',
      request_code: reqRow?.request_code ?? '',
      request_status: reqRow?.request_status ?? '',
      beneficiary_id: d.beneficiary_id,
      beneficiary_code: ben?.beneficiary_code ?? '',
      beneficiary_name: ben ? profileMap.get(ben.user_id) ?? ben.beneficiary_code : 'Beneficiary',
      lead_provider_id: leadId,
      lead_provider_code: prv?.provider_code ?? '',
      lead_provider_name: prv
        ? prv.organisation_name || profileMap.get(prv.user_id) || prv.provider_code
        : 'Lead Provider',
      delivery_status: d.delivery_status,
      destination_address: d.destination_address,
      dispatched_at: d.dispatched_at,
      delivered_at: d.delivered_at,
      delivery_notes: d.delivery_notes ?? d.recipient_confirmation_notes ?? null,
      created_at: d.created_at,
      items: order ? itemsByAllocation.get(order.allocation_id) ?? [] : [],
      events: eventsByDelivery.get(d.id) ?? [],
    };
  });
}

export async function hydrateReadyOrders(
  client: SupabaseClient,
  orders: RawOrderRow[]
): Promise<ReadyForDispatchOrderView[]> {
  if (orders.length === 0) {
    return [];
  }

  const requestIds = Array.from(new Set(orders.map((o) => o.request_id)));
  const beneficiaryIds = Array.from(new Set(orders.map((o) => o.beneficiary_id)));
  const allocationIds = Array.from(new Set(orders.map((o) => o.allocation_id)));

  const [{ data: rawRequests }, { data: rawBeneficiaries }, { data: rawAllocItems }] =
    await Promise.all([
      client.from('relief_requests').select('id, request_code, request_status').in('id', requestIds),
      client.from('beneficiaries').select('id, user_id, beneficiary_code').in('id', beneficiaryIds),
      client
        .from('allocation_items')
        .select('allocation_id, resource_id, allocated_quantity, unit, item_status')
        .in('allocation_id', allocationIds),
    ]);

  const requests = (rawRequests ?? []) as RawRequestRow[];
  const beneficiaries = (rawBeneficiaries ?? []) as RawBeneficiaryRow[];
  const allocItems = (rawAllocItems ?? []) as RawAllocationItemRow[];

  const resourceIds = Array.from(new Set(allocItems.map((i) => i.resource_id)));
  const profileIds = Array.from(new Set(beneficiaries.map((b) => b.user_id)));

  const [{ data: rawResources }, { data: rawProfiles }] = await Promise.all([
    resourceIds.length > 0
      ? client.from('resources').select('id, resource_code, resource_name, unit').in('id', resourceIds)
      : Promise.resolve({ data: [] }),
    profileIds.length > 0
      ? client.from('profiles').select('id, full_name').in('id', profileIds)
      : Promise.resolve({ data: [] }),
  ]);

  const requestMap = new Map(requests.map((r) => [r.id, r]));
  const beneficiaryMap = new Map(beneficiaries.map((b) => [b.id, b]));
  const resourceMap = new Map(((rawResources ?? []) as RawResourceRow[]).map((r) => [r.id, r]));
  const profileMap = new Map(((rawProfiles ?? []) as RawProfileRow[]).map((p) => [p.id, p.full_name]));

  const itemsByAllocation = new Map<string, DeliveryItemSummary[]>();
  for (const item of allocItems) {
    if (item.item_status === 'cancelled') continue;
    const list = itemsByAllocation.get(item.allocation_id) ?? [];
    const existing = list.find((entry) => entry.resource_id === item.resource_id);
    if (existing) {
      existing.quantity += item.allocated_quantity;
    } else {
      const resMeta = resourceMap.get(item.resource_id);
      list.push({
        resource_id: item.resource_id,
        resource_code: resMeta?.resource_code ?? '',
        resource_name: resMeta?.resource_name ?? 'Relief Item',
        unit: resMeta?.unit ?? item.unit,
        quantity: item.allocated_quantity,
      });
    }
    itemsByAllocation.set(item.allocation_id, list);
  }

  return orders.map((o) => {
    const reqRow = requestMap.get(o.request_id);
    const ben = beneficiaryMap.get(o.beneficiary_id);
    return {
      order_id: o.id,
      order_code: o.order_code,
      order_status: o.order_status,
      request_id: o.request_id,
      request_code: reqRow?.request_code ?? '',
      beneficiary_id: o.beneficiary_id,
      beneficiary_code: ben?.beneficiary_code ?? '',
      beneficiary_name: ben ? profileMap.get(ben.user_id) ?? ben.beneficiary_code : 'Beneficiary',
      delivery_address: o.delivery_address,
      created_at: o.created_at,
      items: itemsByAllocation.get(o.allocation_id) ?? [],
    };
  });
}
