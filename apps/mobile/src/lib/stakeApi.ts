import type {
  BookingReconcileDto,
  DuelCategoryDetailDto,
  DuelCategorySummaryDto,
  MyStakeBookingDto,
  PaidDuelJoinResultDto,
  PaidDuelJoinSeatInput,
} from '@testwise/shared';
import { api } from './api';
import { syncServerClock, type StakeDiscoveryFiltersState } from './stakeBookingStore';

export interface StakeCategoriesResponse {
  categories: DuelCategorySummaryDto[];
  totalCount: number;
  wallet: {
    eligibleCoins: number;
    earnedCoins: number;
    purchasedCoins: number;
    entrySource: string;
  };
  serverNow: string;
}

export interface MyStakeBookingsResponse {
  active: MyStakeBookingDto[];
  history: MyStakeBookingDto[];
  serverNow: string;
}

export async function fetchStakeCategories(filters?: Partial<StakeDiscoveryFiltersState>): Promise<StakeCategoriesResponse> {
  const qs = new URLSearchParams();
  if (filters?.q?.trim()) qs.set('q', filters.q.trim());
  if (filters?.format && filters.format !== 'all') qs.set('format', filters.format);
  if (filters?.availability && filters.availability !== 'all') qs.set('availability', filters.availability);
  if (filters?.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters?.examId) qs.set('examId', filters.examId);
  if (filters?.subjectId) qs.set('subjectId', filters.subjectId);
  if (filters?.maxEntry != null) qs.set('maxEntry', String(filters.maxEntry));
  if (filters?.date && filters.date !== 'all') qs.set('date', filters.date);
  if (filters?.sort) qs.set('sort', filters.sort);
  const query = qs.toString();
  const res = await api<StakeCategoriesResponse>(`/v1/duels/paid/categories${query ? `?${query}` : ''}`);
  syncServerClock(res.serverNow);
  return res;
}

export async function fetchStakeCategoryDetail(categoryId: string): Promise<DuelCategoryDetailDto> {
  const res = await api<DuelCategoryDetailDto>(`/v1/duels/paid/categories/${encodeURIComponent(categoryId)}`);
  syncServerClock(res.serverNow);
  return res;
}

export async function fetchMyStakeBookings(): Promise<MyStakeBookingsResponse> {
  const res = await api<MyStakeBookingsResponse>('/v1/duels/paid/bookings');
  syncServerClock(res.serverNow);
  return res;
}

export async function confirmStakeSeatBooking(
  roomId: string,
  payload: PaidDuelJoinSeatInput,
): Promise<PaidDuelJoinResultDto> {
  return api<PaidDuelJoinResultDto>(`/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/join`, {
    method: 'POST',
    body: { ...payload, confirmTerms: true },
  });
}

export async function reconcileStakeBooking(idempotencyKey: string): Promise<BookingReconcileDto> {
  return api<BookingReconcileDto>(`/v1/duels/paid/bookings/reconcile/${encodeURIComponent(idempotencyKey)}`);
}

export async function cancelStakeBooking(roomId: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' });
}
