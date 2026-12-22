import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const PRAYER_NOTIFICATION_IDS = [72001, 72002, 72003, 72004, 72005];

type PrayerDay = {
  dateKey: string;
  timings: Record<"Fajr" | "Dhuhr" | "Asr" | "Maghrib" | "Isha", string>;
  timezone?: string;
};

const PRAYERS = [
  { key: "Fajr", ar: "الفجر", en: "Fajr" },
  { key: "Dhuhr", ar: "الظهر", en: "Dhuhr" },
  { key: "Asr", ar: "العصر", en: "Asr" },
  { key: "Maghrib", ar: "المغرب", en: "Maghrib" },
  { key: "Isha", ar: "العشاء", en: "Isha" },
] as const;

export async function scheduleTodayPrayerNotifications(
  day: PrayerDay,
  lang: "ar" | "en",
): Promise<{ scheduled: number; skipped: number }> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error(lang === "ar"
      ? "التنبيهات المحلية متاحة حاليًا في تطبيق Android فقط."
      : "Local reminders are currently available in the Android app only.");
  }

  const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (day.timezone && deviceTimezone !== day.timezone) {
    throw new Error(lang === "ar"
      ? "المنطقة الزمنية للجهاز لا تطابق منطقة مواقيت الصلاة. غيّر المنطقة الزمنية للجهاز أو استخدم التنبيهات يدويًا."
      : "Your device timezone does not match the prayer-time location. Adjust the device timezone or use the schedule manually.");
  }

  const currentPermission = await LocalNotifications.checkPermissions();
  const permission = currentPermission.display === "granted"
    ? currentPermission
    : await LocalNotifications.requestPermissions();

  if (permission.display !== "granted") {
    throw new Error(lang === "ar"
      ? "لم يتم منح إذن الإشعارات. يمكنك تفعيله من إعدادات الجهاز."
      : "Notification permission was not granted. You can enable it in device settings.");
  }

  await LocalNotifications.cancel({
    notifications: PRAYER_NOTIFICATION_IDS.map(id => ({ id })),
  });

  const [year, month, date] = day.dateKey.split("-").map(Number);
  const now = new Date();
  const notifications = PRAYERS.map((prayer, index) => {
    const [hour, minute] = day.timings[prayer.key].split(":").map(Number);
    const at = new Date(year, month - 1, date, hour, minute, 0, 0);
    return { prayer, at, id: PRAYER_NOTIFICATION_IDS[index] };
  }).filter(item => Number.isFinite(item.at.getTime()) && item.at.getTime() > now.getTime());

  if (notifications.length > 0) {
    await LocalNotifications.schedule({
      notifications: notifications.map(({ prayer, at, id }) => ({
        id,
        title: lang === "ar" ? "مرافقك الرمضاني" : "Ramadan Companion",
        body: lang === "ar" ? "حان وقت صلاة " + prayer.ar : "It is time for " + prayer.en,
        schedule: { at },
      })),
    });
  }

  return {
    scheduled: notifications.length,
    skipped: PRAYERS.length - notifications.length,
  };
}

export async function cancelTodayPrayerNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({
    notifications: PRAYER_NOTIFICATION_IDS.map(id => ({ id })),
  });
}

export async function hasPendingPrayerNotifications(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const pending = await LocalNotifications.getPending();
  return pending.notifications.some(notification =>
    PRAYER_NOTIFICATION_IDS.includes(notification.id),
  );
}
