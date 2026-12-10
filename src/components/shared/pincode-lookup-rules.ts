/** City/state we already hold for a pincode (saved address, prime(), or an earlier lookup). */
export type FilledArea = { pin: string; city: string; state: string }

/**
 * A pincode needs no server lookup when it is the one we already hold AND both city and state are filled.
 * Only a new/changed pincode, or a saved address with a missing city/state, is looked up.
 */
export function isAreaAlreadyResolved(pincode: string, filled: FilledArea): boolean {
  return pincode === filled.pin && filled.city.trim() !== "" && filled.state.trim() !== ""
}
