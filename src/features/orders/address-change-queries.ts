import "server-only"
import { getServerSupabase } from "@/lib/supabase/server"
import { ADDRESS_CHANGE_COLUMNS, mapAddressChange, type AddressChangeRequest, type AddressChangeRow } from "./address-change"

/**
 * Every address change request of an order, newest first (open, approved, rejected, withdrawn). RLS lets the
 * owner and the admin read them. Soft-fails to [] so an order page never breaks if the table is missing.
 */
export async function getAddressChanges(orderId: string): Promise<AddressChangeRequest[]> {
  const supabase = await getServerSupabase()
  const { data, error } = await supabase
    .from("address_change_requests")
    .select(ADDRESS_CHANGE_COLUMNS)
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(20)
    .returns<AddressChangeRow[]>()
  if (error) return []
  return (data ?? []).map(mapAddressChange)
}
