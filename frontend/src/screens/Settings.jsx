import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { getMawaqitSettings, saveMawaqitSettings, syncPrayers } from '../api';
import { IDLE_KEY, IDLE_MS_DEFAULT } from '../constants';

export default function Settings({ onBack, idleMs, setIdleMs }) {
  const [city, setCity] = useState('Eindhoven');
  const [country, setCountry] = useState('Netherlands');
  const [slug, setSlug] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    getMawaqitSettings().then((s) => {
      if (s.city) setCity(s.city);
      if (s.country) setCountry(s.country);
      if (s.mosque_slug) setSlug(s.mosque_slug);
    }).catch(() => {});
  }, []);

  const save = async () => {
    setStatus('جاري الحفظ…');
    try {
      await saveMawaqitSettings({
        mosque_slug: slug,
        city,
        country,
        mosque_name: slug || `${city}, ${country}`,
      });
      const res = await syncPrayers();
      setStatus(res.status === 'ok' ? `تم المزامنة (${res.source || 'mawaqit'})` : (res.message || 'حفظ'));
    } catch {
      setStatus('فشل الحفظ');
    }
  };

  return (
    <div className="family-bg h-full w-full overflow-y-auto p-3 sm:p-4">
      <div className="max-w-xl mx-auto">
        <header className="flex items-center gap-3 mb-3">
          <button className="touch-btn glass rounded-full px-3" onClick={onBack}>
            <ArrowRight className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-black">الإعدادات</h2>
        </header>
        <div className="glass rounded-2xl p-4 flex flex-col gap-3">
          <label className="text-sm font-bold">مدينة الصلاة
            <input className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3" value={city} onChange={(e) => setCity(e.target.value)} />
          </label>
          <label className="text-sm font-bold">الدولة
            <input className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3" value={country} onChange={(e) => setCountry(e.target.value)} />
          </label>
          <label className="text-sm font-bold">Mawaqit slug / رابط المسجد
            <input className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="mosque-slug" />
          </label>
          <label className="text-sm font-bold">شاشة التوقف (ثواني)
            <input
              type="number"
              min="15"
              className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3"
              value={Math.round(idleMs / 1000)}
              onChange={(e) => {
                const ms = Math.max(15, Number(e.target.value) || 60) * 1000;
                setIdleMs(ms);
                localStorage.setItem(IDLE_KEY, String(ms));
              }}
            />
          </label>
          <button className="touch-btn bg-family-gold text-family-ink rounded-2xl font-black" onClick={save}>حفظ ومزامنة المواقيت</button>
          {status && <p className="text-sm">{status}</p>}
        </div>
      </div>
    </div>
  );
}
