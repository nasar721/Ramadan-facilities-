import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const PRAYER_NOTIFICATION_ID_MIN = 200000000;
const PRAYER_NOTIFICATION_ID_MAX = 2147483647;

const idsForDate = (dateKey: string): number[] => {
  const dateNumber = Number(dateKey.replace(/-/g, ""));
  return [0, 1, 2, 3, 4].map(index => dateNumber * 10 + index);
};

const isPrayerNotificationId = (id: number): boolean => {
  if (!Number.isInteger(id) || id < PRAYER_NOTIFICATION_ID_MIN || id > PRAYER_NOTIFICATION_ID_MAX) return false;
  const dateNumber = Math.floor(id / 10);
  const slot = id % 10;
  if (slot < 0 || slot > 4) return false;
  const value = String(dateNumber).padStart(8, "0");
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
};

const todayKey = (): string => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
};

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

  if (day.dateKey !== todayKey()) {
    throw new Error(lang === "ar"
      ? "يمكن جدولة تنبيهات اليوم الحالي فقط. حدّث مواقيت اليوم ثم حاول مجددًا."
      : "Only today's prayer times can be scheduled. Refresh today's schedule and try again.");
  }

  const [year, month, date] = day.dateKey.split("-").map(Number);
  const parsedDate = new Date(year, month - 1, date);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day.dateKey) ||
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== date ||
    PRAYERS.some(prayer => !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.timings[prayer.key]))
  ) {
    throw new Error(lang === "ar"
      ? "بيانات التاريخ أو مواقيت الصلاة غير صالحة؛ حدّث المواقيت قبل التفعيل."
      : "The date or prayer times are invalid. Refresh the schedule before enabling reminders.");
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

  const pending = await LocalNotifications.getPending();
  const ownedPending = pending.notifications.filter(notification => isPrayerNotificationId(notification.id));
  if (ownedPending.length > 0) {
    await LocalNotifications.cancel({
      notifications: ownedPending.map(notification => ({ id: notification.id })),
    });
  }

  const now = new Date();
  const notifications = PRAYERS.map((prayer, index) => {
    const [hour, minute] = day.timings[prayer.key].split(":").map(Number);
    const at = new Date(year, month - 1, date, hour, minute, 0, 0);
    return { prayer, at, id: idsForDate(day.dateKey)[index] };
  }).filter(item => Number.isFinite(item.at.getTime()) && item.at.getTime() > now.getTime());

  if (notifications.length > 0) {
    await LocalNotifications.schedule({
      notifications: notifications.map(({ prayer, at, id }) => ({
        id,
        title: lang === "ar" ? "مرافقك الرمضاني" : "Ramadan Companion",
        body: lang === "ar" ? "حان وقت صلاة " + prayer.ar : "It is time for " + prayer.en,
        isExactNotification: false,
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
  const pending = await LocalNotifications.getPending();
  const ownedPending = pending.notifications.filter(notification => isPrayerNotificationId(notification.id));
  if (ownedPending.length > 0) {
    await LocalNotifications.cancel({
      notifications: ownedPending.map(notification => ({ id: notification.id })),
    });
  }
}

export async function hasPendingPrayerNotifications(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const todayIds = idsForDate(todayKey());
  const pending = await LocalNotifications.getPending();
  const stale = pending.notifications.filter(notification =>
    isPrayerNotificationId(notification.id) && !todayIds.includes(notification.id),
  );
  if (stale.length > 0) {
    await LocalNotifications.cancel({
      notifications: stale.map(notification => ({ id: notification.id })),
    });
  }
  return pending.notifications.some(notification => todayIds.includes(notification.id));
}
