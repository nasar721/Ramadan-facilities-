import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CalendarDays, Clock3, MapPin, RefreshCw } from "lucide-react";
import { getLocalRecord, putLocalRecord } from "../storage/localDatabase";
import { cancelTodayPrayerNotifications, hasPendingPrayerNotifications, scheduleTodayPrayerNotifications } from "../services/prayerNotifications";

type PrayerName = "Fajr" | "Dhuhr" | "Asr" | "Maghrib" | "Isha";
type PrayerTimes = Record<PrayerName, string>;
type LocationSettings = { city: string; country: string };
type CachedPrayerDay = {
  dateKey: string;
  location: LocationSettings;
  timings: PrayerTimes;
  timezone?: string;
  methodName?: string;
  source: string;
  fetchedAt: string;
};

const DEFAULT_LOCATION: LocationSettings = { city: "Aden", country: "Yemen" };
const PRAYERS: { key: PrayerName; ar: string; en: string }[] = [
  { key: "Fajr", ar: "الفجر", en: "Fajr" },
  { key: "Dhuhr", ar: "الظهر", en: "Dhuhr" },
  { key: "Asr", ar: "العصر", en: "Asr" },
  { key: "Maghrib", ar: "المغرب", en: "Maghrib" },
  { key: "Isha", ar: "العشاء", en: "Isha" },
];

const todayKey = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
};
const apiDate = (date = todayKey()) => {
  const [year, month, day] = date.split("-");
  return [day, month, year].join("-");
};
const dateInTimezone = (timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const cleanTime = (value: unknown): string => typeof value === "string" ? value.split(" ")[0] : "";

const PrayerTimesView: React.FC<{ lang: "ar" | "en" }> = ({ lang }) => {
  const isRtl = lang === "ar";
  const [location, setLocation] = useState<LocationSettings>(DEFAULT_LOCATION);
  const [cityInput, setCityInput] = useState(DEFAULT_LOCATION.city);
  const [countryInput, setCountryInput] = useState(DEFAULT_LOCATION.country);
  const [day, setDay] = useState<CachedPrayerDay | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [remindersActive, setRemindersActive] = useState(false);
  const [reminderMessage, setReminderMessage] = useState("");
  const requestSequence = useRef(0);
  const userSelectedLocation = useRef(false);

  const loadTimes = useCallback(async (selected: LocationSettings, forceRefresh = false) => {
    const requestId = ++requestSequence.current;
    const key = `prayer:${selected.city.trim().toLowerCase()}:${selected.country.trim().toLowerCase()}:${todayKey()}`;
    setError("");
    if (!forceRefresh) {
      try {
        const cached = await getLocalRecord<CachedPrayerDay>("prayer-times", key);
        if (requestId !== requestSequence.current) return;
        if (cached?.value) {
          setDay(cached.value);
          setLastUpdated(cached.value.fetchedAt);
        }
      } catch (storageError) {
        console.warn("Unable to read cached prayer times:", storageError);
      }
    }

    if (requestId !== requestSequence.current) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ city: selected.city.trim(), country: selected.country.trim() });
      const fetchForDate = async (date: string) => {
        const response = await fetch(`https://api.aladhan.com/v1/timingsByCity/${apiDate(date)}?${params.toString()}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error(`Prayer times service returned ${response.status}`);
        const payload = await response.json();
        if (payload?.code !== 200 || !payload?.data?.timings) throw new Error("Prayer times response was incomplete.");
        return payload;
      };
      const deviceDate = todayKey();
      let payload = await fetchForDate(deviceDate);
      const timezone = payload.data.meta?.timezone;
      const cityDate = typeof timezone === "string" && timezone
        ? dateInTimezone(timezone)
        : deviceDate;
      if (cityDate !== deviceDate) payload = await fetchForDate(cityDate);
      const raw = payload.data.timings;
      const timings: PrayerTimes = {
        Fajr: cleanTime(raw.Fajr),
        Dhuhr: cleanTime(raw.Dhuhr),
        Asr: cleanTime(raw.Asr),
        Maghrib: cleanTime(raw.Maghrib),
        Isha: cleanTime(raw.Isha),
      };
      if (Object.values(timings).some(value => !/^\d{1,2}:\d{2}$/.test(value))) {
        throw new Error("Prayer times response contained invalid time values.");
      }
      if (requestId !== requestSequence.current) return;
      const record: CachedPrayerDay = {
        dateKey: cityDate,
        location: selected,
        timings,
        timezone: payload.data.meta?.timezone,
        methodName: payload.data.meta?.method?.name,
        source: "AlAdhan Prayer Times API",
        fetchedAt: new Date().toISOString(),
      };
      setDay(record);
      setLastUpdated(record.fetchedAt);
      try {
        await putLocalRecord("prayer-times", key, record);
        if (requestId === requestSequence.current) {
          await putLocalRecord("preferences", "prayer-location", selected);
        }
      } catch (storageError) {
        console.warn("Unable to cache prayer times:", storageError);
      }
    } catch (requestError) {
      if (requestId !== requestSequence.current) return;
      console.warn("Prayer times request failed:", requestError);
      setError(isRtl
        ? "تعذر تحديث المواقيت. ستظهر آخر مواقيت محفوظة إن كانت متاحة."
        : "Could not refresh prayer times. Previously saved times remain available when present.");
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [isRtl]);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      let selected = DEFAULT_LOCATION;
      try {
        const saved = await getLocalRecord<LocationSettings>("preferences", "prayer-location");
        if (saved?.value?.city && saved?.value?.country) selected = saved.value;
      } catch (storageError) {
        console.warn("Unable to read prayer location preference:", storageError);
      }
      // A manual selection made while preferences are loading takes priority.
      if (!active || userSelectedLocation.current) return;
      setLocation(selected);
      setCityInput(selected.city);
      setCountryInput(selected.country);
      void loadTimes(selected);
    };
    void initialize();
    void hasPendingPrayerNotifications().then(setRemindersActive).catch(notificationError => console.warn("Unable to read pending prayer reminders:", notificationError));
    return () => { active = false; };
  }, [loadTimes]);


  // Refresh the schedule after local midnight, including when the app resumes from the background.
  const cityTimezone = day?.timezone;
  const observedDate = useRef(cityTimezone ? dateInTimezone(cityTimezone) : todayKey());
  useEffect(() => {
    const refreshForNewDay = () => {
      if (document.visibilityState === "hidden") return;
      const currentDate = cityTimezone ? dateInTimezone(cityTimezone) : todayKey();
      if (currentDate === observedDate.current) return;
      observedDate.current = currentDate;
      setDay(null);
      setLastUpdated("");
      setRemindersActive(false);
      setReminderMessage("");
      void cancelTodayPrayerNotifications().catch(notificationError =>
        console.warn("Unable to clear previous-day prayer reminders:", notificationError),
      );
      void loadTimes(location, true);
    };

    const intervalId = window.setInterval(refreshForNewDay, 60_000);
    document.addEventListener("visibilitychange", refreshForNewDay);
    window.addEventListener("focus", refreshForNewDay);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshForNewDay);
      window.removeEventListener("focus", refreshForNewDay);
    };
  }, [loadTimes, location, cityTimezone]);

  const enableTodayReminders = async () => {
    if (!day) return;
    setReminderMessage("");
    try {
      const result = await scheduleTodayPrayerNotifications(day, lang);
      setRemindersActive(result.scheduled > 0);
      setReminderMessage(result.scheduled > 0
        ? (isRtl ? "تم تفعيل " + result.scheduled + " تنبيه/تنبيهات لليوم فقط. " + (result.skipped ? "تم تجاوز الصلوات التي مضى وقتها." : "") : result.scheduled + " reminders scheduled for today only. " + (result.skipped ? "Past prayer times were skipped." : ""))
        : (isRtl ? "لا توجد مواقيت متبقية اليوم لجدولة تنبيهات لها." : "There are no remaining prayer times to remind you about today."));
    } catch (notificationError) {
      setRemindersActive(false);
      setReminderMessage(notificationError instanceof Error ? notificationError.message : (isRtl ? "تعذر إعداد التنبيهات." : "Could not set up reminders."));
    }
  };

  const disableTodayReminders = async () => {
    try {
      await cancelTodayPrayerNotifications();
      setRemindersActive(false);
      setReminderMessage(isRtl ? "تم إلغاء تنبيهات الصلاة المجدولة لهذا اليوم." : "Today's scheduled prayer reminders were cancelled.");
    } catch (notificationError) {
      setReminderMessage(notificationError instanceof Error ? notificationError.message : (isRtl ? "تعذر إلغاء التنبيهات." : "Could not cancel reminders."));
    }
  };

  const saveLocation = async () => {
    const city = cityInput.trim();
    const country = countryInput.trim();
    if (!city || !country) {
      setError(isRtl ? "أدخل المدينة والدولة أولًا." : "Enter both city and country.");
      return;
    }

    void cancelTodayPrayerNotifications().catch(notificationError => console.warn("Unable to cancel old prayer reminders:", notificationError));
    setRemindersActive(false);
    setReminderMessage("");
    const selected = { city, country };
    userSelectedLocation.current = true;
    // Do not leave the previous city's schedule visible or schedulable if this fetch fails.
    setDay(null);
    setLastUpdated("");
    setError("");
    setLocation(selected);
    // Start the new request immediately so any older in-flight city request becomes stale.
    void loadTimes(selected);
    try {
      await putLocalRecord("preferences", "prayer-location", selected);
    } catch (storageError) {
      console.warn("Unable to save prayer location preference:", storageError);
      setError(isRtl
        ? "تعذر حفظ المدينة على الجهاز، لكن ستتم محاولة جلب المواقيت."
        : "Could not save this location on the device, but prayer times will still be requested.");
    }
  };

  return (
    <section className="space-y-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-amber-400 uppercase">{isRtl ? "مواقيت اليوم" : "Today's schedule"}</p>
          <h2 className="mt-2 text-3xl font-bold text-white">{isRtl ? "مواقيت الصلاة" : "Prayer times"}</h2>
          <p className="mt-2 text-sm text-slate-400">{isRtl ? "تُحفظ آخر المواقيت لتتمكن من الرجوع إليها دون اتصال." : "The latest schedule is saved for offline viewing."}</p>
        </div>
        <button type="button" onClick={() => void loadTimes(location, true)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-amber-400/30 px-4 py-3 text-sm font-bold text-amber-300 hover:bg-amber-400/10 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          {isRtl ? "تحديث" : "Refresh"}
        </button>
      </div>

      <div className="rounded-3xl border border-slate-700 bg-slate-800/40 p-5 md:p-6 space-y-4">
        <div className="flex items-center gap-2 text-amber-300"><MapPin size={18} /><span className="font-bold">{isRtl ? "المدينة" : "Location"}</span></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-2 text-sm text-slate-300">
            <span>{isRtl ? "المدينة" : "City"}</span>
            <input value={cityInput} onChange={event => setCityInput(event.target.value)} className="w-full rounded-xl border border-slate-600 bg-slate-950/70 px-4 py-3 text-white outline-none focus:border-amber-400" />
          </label>
          <label className="space-y-2 text-sm text-slate-300">
            <span>{isRtl ? "الدولة" : "Country"}</span>
            <input value={countryInput} onChange={event => setCountryInput(event.target.value)} className="w-full rounded-xl border border-slate-600 bg-slate-950/70 px-4 py-3 text-white outline-none focus:border-amber-400" />
          </label>
        </div>
        <button type="button" onClick={saveLocation} disabled={loading} className="rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950 disabled:opacity-50">{isRtl ? "حفظ المدينة وجلب المواقيت" : "Save location and load times"}</button>
      </div>

      {error && <p role="status" aria-live="polite" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}
      {loading && !day && <p className="text-sm text-slate-400">{isRtl ? "جارٍ جلب المواقيت..." : "Loading prayer times..."}</p>}

      {day && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {PRAYERS.map((prayer, index) => (
              <div key={prayer.key} className={`rounded-2xl border p-5 ${index === 3 ? "border-amber-400/40 bg-amber-400/10" : "border-slate-700 bg-slate-800/50"}`}>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="font-semibold">{isRtl ? prayer.ar : prayer.en}</span>
                  <Clock3 size={17} className="text-amber-400" />
                </div>
                <p className="mt-3 text-3xl font-bold tabular-nums text-white" dir="ltr">{day.timings[prayer.key]}</p>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-900/50 p-4 text-xs leading-6 text-slate-400 space-y-1">
            <p className="flex items-center gap-2 text-slate-300"><CalendarDays size={14} />{isRtl ? `الموقع: ${day.location.city}، ${day.location.country}` : `Location: ${day.location.city}, ${day.location.country}`}</p>
            {day.timezone && <p>{isRtl ? "المنطقة الزمنية" : "Timezone"}: {day.timezone}</p>}
            {day.methodName && <p>{isRtl ? "طريقة الحساب" : "Calculation method"}: {day.methodName}</p>}
            <p>{isRtl ? "المصدر" : "Source"}: {day.source}</p>
            {lastUpdated && <p>{isRtl ? "آخر تحديث" : "Last updated"}: {new Date(lastUpdated).toLocaleString(isRtl ? "ar" : "en")}</p>}
            <p className="pt-1">{isRtl ? "قد تختلف المواقيت عن تقويم وزارة الأوقاف أو المسجد المحلي؛ قارنها بالمصدر الرسمي في منطقتك." : "Times may differ from your local mosque or official authority. Please compare with your local official schedule."}</p>
          </div>
        </>
      )}

      <div className="rounded-2xl border border-sky-400/20 bg-sky-400/5 p-4 text-sm text-slate-300 space-y-3">
        <div className="flex items-center gap-2 font-bold text-sky-200"><Bell size={16} />{isRtl ? "تنبيهات الصلاة المحلية" : "Local prayer reminders"}</div>
        <p className="text-slate-400">{isRtl ? "اختياري: يمكنك جدولة تنبيهات المواقيت المتبقية لهذا اليوم على Android فقط. سيطلب التطبيق الإذن بعد ضغطك، ولا يستخدم التنبيهات المتكررة أو صلاحية المنبه الدقيق." : "Optional: schedule reminders for the remaining prayer times today on Android only. Permission is requested only after you tap the button. Repeating notifications and exact-alarm permission are not used."}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void enableTodayReminders()} disabled={!day || loading} className="rounded-xl bg-sky-300 px-4 py-2.5 font-bold text-slate-950 disabled:opacity-50">{isRtl ? "تفعيل تنبيهات اليوم" : "Enable reminders for today"}</button>
          <button type="button" onClick={() => void disableTodayReminders()} disabled={!remindersActive} className="rounded-xl border border-slate-600 px-4 py-2.5 font-semibold text-slate-200 disabled:opacity-50">{isRtl ? "إلغاء التنبيهات" : "Cancel reminders"}</button>
        </div>
        {reminderMessage && <p role="status" aria-live="polite" className="text-xs leading-6 text-sky-100">{reminderMessage}</p>}
      </div>
    </section>
  );
};

export default PrayerTimesView;
