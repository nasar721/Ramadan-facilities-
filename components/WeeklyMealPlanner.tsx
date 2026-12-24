import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ShoppingBasket, Plus, Trash2, Check, ListPlus } from "lucide-react";
import { listLocalRecords, putLocalRecord, deleteLocalRecord, LocalRecord } from "../storage/localDatabase";
import { RamadanRecipe } from "../types";

type MealType = "Iftar" | "Suhoor";
type MealPlanItem = { id: string; date: string; mealType: MealType; title: string };
type ShoppingItem = { id: string; name: string; checked: boolean };
type WeekPlan = { weekStart: string; items: MealPlanItem[] };
type ShoppingList = { items: ShoppingItem[] };

interface Props {
  lang: "ar" | "en";
  recipe?: RamadanRecipe | null;
  mealType?: MealType;
}

const dateKey = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const mondayOf = (value: string) => {
  const date = new Date(`${value}T12:00:00`);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return dateKey(date);
};

const addDays = (value: string, days: number) => {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dateKey(date);
};

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const WeeklyMealPlanner: React.FC<Props> = ({ lang, recipe, mealType = "Iftar" }) => {
  const ar = lang === "ar";
  const today = dateKey(new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [type, setType] = useState<MealType>(mealType);

  useEffect(() => {
    setType(mealType);
  }, [mealType]);
  const [title, setTitle] = useState("");
  const [plan, setPlan] = useState<MealPlanItem[]>([]);
  const planRef = useRef<MealPlanItem[]>([]);
  const planWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const [shopping, setShopping] = useState<ShoppingItem[]>([]);
  const shoppingRef = useRef<ShoppingItem[]>([]);
  const shoppingWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const [shoppingLoaded, setShoppingLoaded] = useState(false);
  const [shoppingName, setShoppingName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const weekStart = useMemo(() => mondayOf(selectedDate), [selectedDate]);
  const activeWeekRef = useRef(weekStart);
  activeWeekRef.current = weekStart;
  const weekEnd = addDays(weekStart, 6);
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const labels = ar
    ? ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
    : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setShoppingLoaded(false);
    Promise.all([
      listLocalRecords<WeekPlan>("weekly-meal-plans"),
      listLocalRecords<ShoppingList>("shopping-lists"),
    ]).then(([plans, lists]) => {
      if (!active) return;
      const current = plans.find(item => item.id === weekStart);
      const loadedPlan = current?.value.items ?? [];
      planRef.current = loadedPlan;
      setPlan(loadedPlan);
      const savedShopping = lists.find(item => item.id === "main")?.value.items ?? [];
      shoppingRef.current = savedShopping;
      setShopping(savedShopping);
      setShoppingLoaded(true);
      setError("");
    }).catch(() => {
      if (active) setError(ar ? "تعذر تحميل بيانات التخطيط المحلية." : "Could not load local planning data.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [weekStart, ar]);

  const savePlan = (items: MealPlanItem[]) => {
    const targetWeek = weekStart;
    planRef.current = items;
    setPlan(items);
    planWriteQueue.current = planWriteQueue.current
      .catch(() => undefined)
      .then(async () => {
        await putLocalRecord<WeekPlan>("weekly-meal-plans", targetWeek, { weekStart: targetWeek, items });
        if (activeWeekRef.current === targetWeek) setError("");
      })
      .catch(() => {
        if (activeWeekRef.current === targetWeek) {
          setError(ar ? "تعذر حفظ الخطة. تحقق من مساحة التخزين ثم أعد المحاولة." : "Could not save the plan. Check local storage and try again.");
        }
      });
  };

  const saveShopping = (items: ShoppingItem[]) => {
    // Update the in-memory source synchronously, then serialize writes so rapid taps cannot overwrite each other.
    shoppingRef.current = items;
    setShopping(items);
    shoppingWriteQueue.current = shoppingWriteQueue.current
      .catch(() => undefined)
      .then(async () => {
        await putLocalRecord<ShoppingList>("shopping-lists", "main", { items });
        setError("");
      })
      .catch(() => {
        setError(ar ? "تعذر حفظ قائمة المشتريات." : "Could not save the shopping list.");
      });
  };

  const addMeal = () => {
    const value = title.trim();
    if (loading || !value) return;
    void savePlan([...plan, { id: makeId(), date: selectedDate, mealType: type, title: value }]);
    setTitle("");
  };

  const addShoppingItem = () => {
    const value = shoppingName.trim();
    if (!value) return;
    void saveShopping([...shoppingRef.current, { id: makeId(), name: value, checked: false }]);
    setShoppingName("");
  };

  const addIngredients = () => {
    if (!recipe) return;
    const currentShopping = shoppingRef.current;
    const existing = new Set(currentShopping.map(item => item.name.trim().toLocaleLowerCase()));
    const additions = recipe.ingredients
      .filter(name => !existing.has(name.trim().toLocaleLowerCase()))
      .map(name => ({ id: makeId(), name, checked: false }));
    if (additions.length) void saveShopping([...currentShopping, ...additions]);
  };

  const changeWeek = (offset: number) => setSelectedDate(addDays(selectedDate, offset * 7));
  const mealItems = plan.filter(item => item.date === selectedDate);
  const t = ar ? {
    heading: "مخطط الوجبات الأسبوعي", sub: "نظّم الإفطار والسحور واحفظ خطتك على جهازك",
    date: "اليوم", kind: "نوع الوجبة", iftar: "إفطار", suhoor: "سحور",
    mealName: "اسم الوجبة", add: "إضافة للخطة", empty: "لا توجد وجبات مخططة لهذا اليوم.",
    shopping: "قائمة المشتريات", item: "أضف مكوّنًا أو سلعة", addItem: "إضافة",
    addIngredients: "أضف مكونات الوصفة الحالية", previous: "الأسبوع السابق", next: "الأسبوع التالي",
    remove: "حذف", remaining: "متبقية", done: "مكتملة"
  } : {
    heading: "Weekly meal planner", sub: "Plan Iftar and Suhoor and keep the plan on this device",
    date: "Day", kind: "Meal type", iftar: "Iftar", suhoor: "Suhoor",
    mealName: "Meal name", add: "Add to plan", empty: "No meals planned for this day.",
    shopping: "Shopping list", item: "Add an ingredient or item", addItem: "Add",
    addIngredients: "Add current recipe ingredients", previous: "Previous week", next: "Next week",
    remove: "Remove", remaining: "remaining", done: "completed"
  };

  return (
    <section className="space-y-5 rounded-3xl border border-slate-700 bg-slate-900/50 p-5 md:p-7" dir={ar ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-white"><CalendarDays className="text-amber-300" size={22} />{t.heading}</h2>
          <p className="mt-1 text-sm text-slate-400">{t.sub}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => changeWeek(-1)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">{t.previous}</button>
          <button type="button" onClick={() => changeWeek(1)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">{t.next}</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
        <span>{weekStart} — {weekEnd}</span>
        <span className="text-slate-500">•</span>
        <span>{plan.length} {ar ? "وجبة هذا الأسبوع" : "meals this week"}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {days.map((day, index) => (
          <button key={day} type="button" onClick={() => setSelectedDate(day)}
            className={`rounded-xl border p-3 text-start transition ${selectedDate === day ? "border-amber-400 bg-amber-400/10 text-amber-200" : "border-slate-700 bg-slate-800/60 text-slate-300"}`}>
            <span className="block text-xs opacity-70">{labels[index]}</span>
            <span className="mt-1 block text-sm font-semibold">{day.slice(5)}</span>
            <span className="mt-1 block text-[11px] opacity-60">{plan.filter(item => item.date === day).length} {ar ? "وجبات" : "meals"}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto]">
        <label className="space-y-1 text-xs text-slate-400">{t.date}
          <input type="date" value={selectedDate} min={weekStart} max={weekEnd} onChange={event => setSelectedDate(event.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-sm text-white" />
        </label>
        <label className="space-y-1 text-xs text-slate-400">{t.kind}
          <select value={type} onChange={event => setType(event.target.value as MealType)} className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-sm text-white">
            <option value="Iftar">{t.iftar}</option><option value="Suhoor">{t.suhoor}</option>
          </select>
        </label>
        <label className="space-y-1 text-xs text-slate-400">{t.mealName}
          <input value={title} onChange={event => setTitle(event.target.value)} onKeyDown={event => { if (event.key === "Enter") addMeal(); }} placeholder={t.mealName} className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-sm text-white" />
        </label>
        <button type="button" onClick={addMeal} disabled={loading || !title.trim()} className="self-end rounded-xl bg-amber-400 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"><Plus size={16} className="inline" /> {t.add}</button>
      </div>

      {loading ? <p className="text-sm text-slate-400">{ar ? "جارٍ تحميل الخطة..." : "Loading plan..."}</p> : (
        <div className="space-y-2">
          {mealItems.length === 0 && <p className="rounded-xl bg-slate-800/50 p-4 text-sm text-slate-400">{t.empty}</p>}
          {mealItems.map(item => (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-800/50 p-3">
              <div><span className={`me-2 rounded-full px-2 py-1 text-xs ${item.mealType === "Iftar" ? "bg-amber-400/10 text-amber-300" : "bg-emerald-400/10 text-emerald-300"}`}>{item.mealType === "Iftar" ? t.iftar : t.suhoor}</span><span className="text-sm text-white">{item.title}</span></div>
              <button type="button" onClick={() => void savePlan(planRef.current.filter(entry => entry.id !== item.id))} aria-label={t.remove} className="rounded-lg p-2 text-rose-300 hover:bg-rose-400/10"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="border-t border-slate-700 pt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-bold text-white"><ShoppingBasket className="text-emerald-300" size={20} />{t.shopping}</h3>
          {recipe && <button type="button" onClick={addIngredients} disabled={!shoppingLoaded} className="flex items-center gap-2 rounded-lg border disabled:opacity-40 border-emerald-400/30 px-3 py-2 text-xs text-emerald-200"><ListPlus size={15} />{t.addIngredients}</button>}
        </div>
        <div className="flex gap-2">
          <input value={shoppingName} onChange={event => setShoppingName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") addShoppingItem(); }} disabled={!shoppingLoaded} placeholder={t.item} className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 p-3 text-sm text-white" />
          <button type="button" onClick={addShoppingItem} disabled={!shoppingLoaded || !shoppingName.trim()} className="rounded-xl bg-emerald-500 px-4 font-bold text-slate-950 disabled:opacity-40">{t.addItem}</button>
        </div>
        <div className="mt-3 space-y-2">
          {shopping.map(item => (
            <div key={item.id} className="flex items-center gap-3 rounded-lg bg-slate-800/50 px-3 py-2">
              <button type="button" onClick={() => void saveShopping(shoppingRef.current.map(entry => entry.id === item.id ? { ...entry, checked: !entry.checked } : entry))} disabled={!shoppingLoaded} aria-label={item.checked ? t.remaining : t.done} className={`flex h-5 w-5 items-center justify-center rounded border ${item.checked ? "border-emerald-400 bg-emerald-400 text-slate-950" : "border-slate-500"}`}>{item.checked && <Check size={13} />}</button>
              <span className={`flex-1 text-sm ${item.checked ? "text-slate-500 line-through" : "text-slate-200"}`}>{item.name}</span>
              <button type="button" onClick={() => void saveShopping(shoppingRef.current.filter(entry => entry.id !== item.id))} disabled={!shoppingLoaded} aria-label={t.remove} className="p-1 text-rose-300"><Trash2 size={15} /></button>
            </div>
          ))}
          {shopping.length === 0 && <p className="py-2 text-xs text-slate-500">{ar ? "قائمة المشتريات فارغة." : "Your shopping list is empty."}</p>}
        </div>
        {shopping.length > 0 && <p className="mt-2 text-xs text-slate-500">{shopping.filter(item => item.checked).length} / {shopping.length} {t.done}</p>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    </section>
  );
};

export default WeeklyMealPlanner;
