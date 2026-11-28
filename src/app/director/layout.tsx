import { requireDirectorAccess } from "@/lib/director-auth";
import { getNotificationPreferencesForMember } from "@/lib/notification-preferences";
import { getNotificationInboxForMember } from "@/lib/notifications";
import { DirectorShell } from "@/components/director/director-shell";

export const dynamic = "force-dynamic";

export default async function DirectorLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const membership = await requireDirectorAccess();
  const [pushPreferences, notificationInbox] = await Promise.all([
    getNotificationPreferencesForMember(membership, "director"),
    getNotificationInboxForMember(membership, "director"),
  ]);

  return (
    <DirectorShell
      email={membership.user.email}
      pushPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY}
      pushPreferences={pushPreferences}
      notificationInbox={notificationInbox}
      notificationCabinet="director"
    >
      {children}
    </DirectorShell>
  );
}
