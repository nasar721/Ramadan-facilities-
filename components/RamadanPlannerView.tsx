import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, Circle, ListChecks, Plus, Trash2, Pencil, X } from 'lucide-react';
import { deleteLocalRecord, listLocalRecords, putLocalRecord, LocalRecord } from '../storage/localDatabase';

interface Props { lang: 'ar' | 'en' }
interface PlannerTask {
  title: string;
  date: string;
  period: 'daily' | 'weekly';
  completed: boolean;
  createdAt: string;
}

const todayLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10);
};

const copy = {
  ar: {
    eyebrow: 'خطوة صغيرة كل يوم', title: 'خطتي الرمضانية',
    description: 'أضف أهدافك ومهامك وتابع إنجازك. تُحفظ بياناتك على هذا الجهاز وتعمل دون اتصال.',
    daily: 'مهام يومية', weekly: 'أهداف أسبوعية', add: 'إضافة مهمة', edit: 'تعديل المهمة', update: 'حفظ التعديلات', cancel: 'إلغاء',
    placeholder: 'اكتب المهمة أو الهدف...', date: 'التاريخ', save: 'حفظ المهمة',
    done: 'مكتملة', pending: 'قيد الإنجاز', empty: 'لا توجد مهام بعد. أضف أول مهمة لتبدأ.',
    today: 'إنجاز اليوم', week: 'إنجاز الأسبوع', delete: 'حذف المهمة',
    loadError: 'تعذر تحميل المهام من التخزين المحلي.', saveError: 'تعذر حفظ المهمة. تحقق من مساحة التخزين.',
    removeError: 'تعذر حذف المهمة.'
  },
  en: {
    eyebrow: 'Small steps, every day', title: 'My Ramadan Plan',
    description: 'Add goals and tasks, then track your progress. Your data is stored on this device and works offline.',
    daily: 'Daily tasks', weekly: 'Weekly goals', add: 'Add task', edit: 'Edit task', update: 'Save changes', cancel: 'Cancel',
    placeholder: 'Write a task or goal...', date: 'Date', save: 'Save task',
    done: 'Completed', pending: 'In progress', empty: 'No tasks yet. Add your first task to get started.',
    today: "Today's progress", week: "This week's progress", delete: 'Delete task',
    loadError: 'Could not load tasks from local storage.', saveError: 'Could not save the task. Check available storage.',
    removeError: 'Could not delete the task.'
  }
};

const RamadanPlannerView: React.FC<Props> = ({ lang }) => {
  const t = copy[lang];
  const isRtl = lang === 'ar';
  const [tasks, setTasks] = useState<LocalRecord<PlannerTask>[]>([]);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [period, setPeriod] = useState<'daily' | 'weekly'>('daily');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listLocalRecords<PlannerTask>('tasks')
      .then(records => { if (active) setTasks(records); })
      .catch(() => { if (active) setError(t.loadError); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [t.loadError]);

  const resetForm = () => {
    setTitle('');
    setDate(todayLocal());
    setPeriod('daily');
    setEditingId(null);
  };

  const startEditing = (record: LocalRecord<PlannerTask>) => {
    setEditingId(record.id);
    setTitle(record.value.title);
    setDate(record.value.date);
    setPeriod(record.value.period);
    setError('');
  };

  const addTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || saving) return;
    setSaving(true);
    const id = editingId ?? (globalThis.crypto?.randomUUID?.() ?? `task-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const existing = editingId ? tasks.find(item => item.id === editingId)?.value : undefined;
    const task: PlannerTask = { title: cleanTitle, date, period, completed: existing?.completed ?? false, createdAt: existing?.createdAt ?? new Date().toISOString() };
    try {
      const saved = await putLocalRecord('tasks', id, task);
      setTasks(previous => editingId
        ? previous.map(item => item.id === id ? saved : item)
        : [saved, ...previous]);
      resetForm();
      setError('');
    } catch { setError(t.saveError); }
    finally { setSaving(false); }
  };

  const toggleTask = async (record: LocalRecord<PlannerTask>) => {
    try {
      const saved = await putLocalRecord('tasks', record.id, { ...record.value, completed: !record.value.completed });
      setTasks(previous => previous.map(item => item.id === record.id ? saved : item));
      setError('');
    } catch { setError(t.saveError); }
  };

  const removeTask = async (id: string) => {
    try {
      await deleteLocalRecord('tasks', id);
      setTasks(previous => previous.filter(item => item.id !== id));
      setError('');
    } catch { setError(t.removeError); }
  };

  const today = todayLocal();
  const weekStart = useMemo(() => {
    const d = new Date(`${today}T12:00:00`);
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  }, [today]);
  const weekEnd = useMemo(() => {
    const d = new Date(`${weekStart}T12:00:00`);
    d.setDate(d.getDate() + 6);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  }, [weekStart]);
  const todayTasks = tasks.filter(item => item.value.period === 'daily' && item.value.date === today);
  const weeklyTasks = tasks.filter(item => item.value.period === 'weekly' && item.value.date >= weekStart && item.value.date <= weekEnd);
  const progress = (items: LocalRecord<PlannerTask>[]) => items.length ? Math.round(items.filter(item => item.value.completed).length / items.length * 100) : 0;

  const renderGroup = (items: LocalRecord<PlannerTask>[], heading: string) => (
    <section className="rounded-3xl border border-slate-700 bg-slate-800/30 p-5 md:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-white">{heading}</h3>
        <span className="text-sm text-amber-300 tabular-nums">{items.filter(item => item.value.completed).length}/{items.length}</span>
      </div>
      {items.length === 0 ? <p className="text-sm text-slate-500 py-3">{t.empty}</p> : items.map(item => (
        <div key={item.id} className="flex items-center gap-3 rounded-2xl bg-slate-900/70 border border-slate-700/70 p-3">
          <button type="button" onClick={() => void toggleTask(item)} aria-label={item.value.completed ? t.pending : t.done} className={`shrink-0 ${item.value.completed ? 'text-emerald-400' : 'text-slate-500 hover:text-amber-300'}`}>
            {item.value.completed ? <Check size={21} /> : <Circle size={21} />}
          </button>
          <div className="min-w-0 flex-1">
            <p className={`break-words ${item.value.completed ? 'line-through text-slate-500' : 'text-slate-200'}`}>{item.value.title}</p>
            <p className="text-xs text-slate-500 mt-1">{item.value.date}</p>
          </div>
          <button type="button" onClick={() => startEditing(item)} aria-label={t.edit} title={t.edit} className="p-2 text-slate-500 hover:text-sky-300"><Pencil size={16} /></button>
          <button type="button" onClick={() => void removeTask(item.id)} aria-label={t.delete} title={t.delete} className="p-2 text-slate-500 hover:text-rose-400"><Trash2 size={16} /></button>
        </div>
      ))}
    </section>
  );

  return (
    <div className={`space-y-7 animate-in fade-in slide-in-from-bottom-4 duration-500 ${isRtl ? 'text-right' : ''}`}>
      <header className="space-y-2">
        <p className="text-sky-300 text-xs font-bold tracking-widest uppercase">{t.eyebrow}</p>
        <h1 className="text-4xl font-bold text-white">{t.title}</h1>
        <p className="text-slate-400 leading-relaxed">{t.description}</p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { label: t.today, value: progress(todayTasks), count: todayTasks.length, icon: <CalendarDays size={20} /> },
          { label: t.week, value: progress(weeklyTasks), count: weeklyTasks.length, icon: <ListChecks size={20} /> }
        ].map(item => (
          <div key={item.label} className="rounded-2xl border border-slate-700 bg-slate-800/40 p-5">
            <div className="flex items-center justify-between text-slate-400"><span>{item.label}</span><span className="text-sky-300">{item.icon}</span></div>
            <div className="mt-3 flex items-end justify-between"><strong className="text-3xl text-white tabular-nums">{item.value}%</strong><span className="text-xs text-slate-500">{item.count} {lang === 'ar' ? 'مهام' : 'tasks'}</span></div>
            <div className="h-2 mt-3 rounded-full bg-slate-700 overflow-hidden"><div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${item.value}%` }} /></div>
          </div>
        ))}
      </div>

      <form onSubmit={addTask} className="rounded-3xl border border-sky-400/20 bg-slate-800/40 p-5 md:p-6 space-y-4">
        <h3 className="font-bold text-white flex items-center gap-2">{editingId ? <Pencil size={18} className="text-sky-300" /> : <Plus size={18} className="text-sky-300" />}{editingId ? t.edit : t.add}</h3>
        <input value={title} onChange={event => setTitle(event.target.value)} maxLength={160} required placeholder={t.placeholder} className="w-full rounded-xl bg-slate-950 border border-slate-700 px-4 py-3 text-white outline-none focus:border-sky-400" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-2 text-sm text-slate-400"><span>{t.date}</span><input type="date" value={date} onChange={event => setDate(event.target.value)} required className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-3 text-white" /></label>
          <label className="space-y-2 text-sm text-slate-400"><span>{lang === 'ar' ? 'نوع الهدف' : 'Goal type'}</span><select value={period} onChange={event => setPeriod(event.target.value as 'daily' | 'weekly')} className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-3 text-white"><option value="daily">{t.daily}</option><option value="weekly">{t.weekly}</option></select></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving || !title.trim()} disabled={!title.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-400 px-6 py-3 font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50">{editingId ? <Check size={17} /> : <Plus size={17} />}{editingId ? t.update : t.save}</button>
          {editingId && <button type="button" onClick={resetForm} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-600 px-5 py-3 font-semibold text-slate-300 hover:bg-slate-700"><X size={17} />{t.cancel}</button>}
        </div>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      </form>

      {loading ? <p className="text-slate-400">{lang === 'ar' ? 'جارٍ تحميل المهام...' : 'Loading tasks...'}</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {renderGroup(todayTasks, t.daily)}
          {renderGroup(weeklyTasks, t.weekly)}
        </div>
      )}
    </div>
  );
};

export default RamadanPlannerView;
