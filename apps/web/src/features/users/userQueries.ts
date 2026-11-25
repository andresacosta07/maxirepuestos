import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role } from '@maxi/shared';
import { api } from '../../lib/api';

export interface UserRow {
  id: string;
  name: string;
  username: string;
  role: Role;
  isActive: boolean;
  /** Too many wrong PINs: blocked for a few minutes. */
  isLocked: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => api.get<UserRow[]>('/users') });

/** Create / edit / reset the PIN of a user. The list refreshes after each one. */
export function useUserActions() {
  const client = useQueryClient();
  const done = () => void client.invalidateQueries({ queryKey: ['users'] });
  return {
    create: useMutation({
      mutationFn: (body: { name: string; username: string; role: Role; pin: string }) => api.postJson<UserRow>('/users', body),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: { name?: string; role?: Role; isActive?: boolean } }) => api.patchJson<UserRow>(`/users/${id}`, body),
      onSuccess: done,
    }),
    resetPin: useMutation({
      mutationFn: ({ id, pin }: { id: string; pin: string }) => api.postJson<{ ok: boolean }>(`/users/${id}/reset-pin`, { pin }),
      onSuccess: done,
    }),
  };
}

/** The signed-in person changes their own PIN. */
export const useChangeOwnPin = () =>
  useMutation({ mutationFn: (body: { currentPin: string; newPin: string }) => api.postJson<{ ok: boolean }>('/auth/change-pin', body) });
