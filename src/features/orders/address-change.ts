/** A customer's request to change the address of a confirmed order (table address_change_requests, migration 0084). */
export type AddressChangeStatus = "requested" | "approved" | "rejected" | "withdrawn"

export type AddressChangeRequest = {
  id: string
  status: AddressChangeStatus
  /** The address the customer asked for. */
  name: string
  phone: string
  address: string
  city: string
  pincode: string
  note: string | null
  /** Why it was rejected (shown to the customer). */
  adminNote: string | null
  createdAt: string
  decidedAt: string | null
}

export type AddressChangeRow = {
  id: string
  status: AddressChangeStatus
  customer_name: string
  phone: string
  address: string
  city: string
  pincode: string
  note: string | null
  admin_note: string | null
  created_at: string
  decided_at: string | null
}

export const ADDRESS_CHANGE_COLUMNS = "id, status, customer_name, phone, address, city, pincode, note, admin_note, created_at, decided_at"

export function mapAddressChange(row: AddressChangeRow): AddressChangeRequest {
  return {
    id: row.id,
    status: row.status,
    name: row.customer_name,
    phone: row.phone,
    address: row.address,
    city: row.city,
    pincode: row.pincode,
    note: row.note,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  }
}

/** Most address change requests one order can ever get (every request counts, withdrawn too). SQL twin: request_address_change (migration 0087). */
export const ADDRESS_CHANGE_REQUEST_LIMIT = 3
