"use client";

import { useEffect, useState } from "react";

import { Button, Dialog, Tag } from "@/components/ui";
import { getJson, postJson } from "@/lib/api";
import { startLive } from "@/lib/live";

const INBOX_URL = "/api/company/inbox/";

type Item = { id: string; kind: string; label: string; created_at: string; read: boolean };
type Inbox = { refresh_seconds: number; unread: number; items: Item[] };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

/** The bell in the top bar: how many notices are new, and the latest ones in a popup. Opening it
 * marks them read, but the ones that were new stay marked New until it is closed. */
export function NotificationBell() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [opened, setOpened] = useState<Inbox | null>(null);

  useEffect(
    () =>
      startLive(
        () => getJson<Inbox>(INBOX_URL),
        (result) => {
          if (result.ok) setInbox(result.data);
        },
      ),
    [],
  );

  async function change(open: boolean) {
    if (!open) return setOpened(null);
    if (!inbox) return;
    setOpened(inbox);
    const result = await postJson<Inbox>(`${INBOX_URL}read/`, {});
    if (result.ok) setInbox(result.data);
  }

  if (!inbox) return null;
  const shown = opened ?? inbox;
  return (
    <Dialog
      title="Notifications"
      open={opened !== null}
      onOpenChange={(open) => void change(open)}
      trigger={
        <Button variant="secondary">
          Notifications{inbox.unread > 0 && <Tag variant="live">{inbox.unread}</Tag>}
        </Button>
      }
    >
      {shown.items.length === 0 ? (
        <p role="status">No notifications.</p>
      ) : (
        <ul className="notice-list" aria-label="Notifications">
          {shown.items.map((item) => (
            <li key={item.id}>
              <span>{item.label}</span>{" "}
              <span className="notice-list__time">{when(item.created_at)}</span>
              {!item.read && <Tag variant="live">New</Tag>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
