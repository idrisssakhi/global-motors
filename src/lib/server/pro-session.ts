import type { User } from '@supabase/supabase-js';

import { createClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/cars';
import type { ProAccount, ProPrice } from '@/lib/pro';

export type ProSession =
  | { kind: 'anonymous' }
  /** Signed in but not a professional (e.g. the shop's admin account). */
  | { kind: 'no_account'; user: User }
  | { kind: 'pro'; user: User; pro: ProAccount };

/** The signed-in visitor and their professional account, from the request cookies. */
export async function getProSession(): Promise<ProSession> {
  if (!isSupabaseConfigured()) return { kind: 'anonymous' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { kind: 'anonymous' };

  const { data } = await supabase
    .from('pro_accounts')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!data) return { kind: 'no_account', user };
  return { kind: 'pro', user, pro: data as ProAccount };
}

/**
 * Pro prices visible to the signed-in user. RLS returns rows only to
 * approved pros (and admins), so nothing leaks to anyone else.
 */
export async function getVisibleProPrices(carIds?: string[]): Promise<Map<string, ProPrice>> {
  const supabase = await createClient();
  let query = supabase.from('car_pro_prices').select('car_id, price_eur, price_ht');
  if (carIds) query = query.in('car_id', carIds);
  const { data, error } = await query;
  if (error) {
    console.error('getVisibleProPrices:', error.message);
    return new Map();
  }
  return new Map(
    (data ?? []).map((r) => [
      r.car_id as string,
      {
        car_id: r.car_id as string,
        price_eur: Number(r.price_eur),
        price_ht: r.price_ht == null ? null : Number(r.price_ht),
      },
    ])
  );
}

/**
 * Whether the car has a "Rapport d'expertise" the signed-in user may open
 * (RLS: admins and approved pros). False while migration 20261218120000
 * is not pushed.
 */
export async function hasVisibleExpertise(carId: string): Promise<boolean> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from('car_expertises')
    .select('car_id', { count: 'exact', head: true })
    .eq('car_id', carId);
  return !error && (count ?? 0) > 0;
}
