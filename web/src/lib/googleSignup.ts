/** Where the signed ticket from Google's confirmation waits while the person picks their account
 * type. It lives in this tab only and is never put in an address. Storage can be blocked, so
 * every call says whether it worked. */
const STORAGE_KEY = "google_signup_ticket";

export function saveGoogleTicket(ticket: string): boolean {
  try {
    sessionStorage.setItem(STORAGE_KEY, ticket);
    return true;
  } catch {
    return false;
  }
}

export function readGoogleTicket(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearGoogleTicket() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear when storage is blocked.
  }
}
