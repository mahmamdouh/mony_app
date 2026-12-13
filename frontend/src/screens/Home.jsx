import { Play, Pause, SkipForward, Volume2, Gamepad2, BookOpen, Settings } from 'lucide-react';
import DatePrayerWeather from '../components/DatePrayerWeather';
import { RADIO_STATIONS } from '../constants';

export default function Home({
  now,
  radioIndex,
  setRadioIndex,
  radioOn,
  onRadioToggle,
  volume,
  onVolume,
  songs,
  song,
  setSong,
  songOn,
  onSongToggle,
  onOpen,
}) {
  const station = RADIO_STATIONS[radioIndex];

  return (
    <div className="family-bg h-full w-full overflow-y-auto p-3 sm:p-4">
      <div className="max-w-5xl mx-auto flex flex-col gap-3 pb-4">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-[10px] tracking-[0.25em] uppercase text-family-gold font-black">Family Hub</p>
            <h1 className="text-xl sm:text-2xl font-black">Elmohtady Family</h1>
          </div>
          <button className="touch-btn glass rounded-full px-3" onClick={() => onOpen('settings')}>
            <Settings className="w-5 h-5" />
          </button>
        </header>

        <DatePrayerWeather now={now} compact />

        <section className="glass rounded-2xl p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-family-gold font-bold">Radio</p>
              <p className="font-bold truncate">{station.name}</p>
              <p className="text-xs opacity-70">{station.location}</p>
            </div>
            <div className="flex gap-2">
              <button
                className="touch-btn glass rounded-full px-3"
                onClick={() => setRadioIndex((radioIndex + 1) % RADIO_STATIONS.length)}
              >
                <SkipForward className="w-5 h-5" />
              </button>
              <button className="touch-btn bg-family-gold text-family-ink rounded-full px-4" onClick={onRadioToggle}>
                {radioOn ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </section>

        <section className="glass rounded-2xl p-3">
          <div className="flex items-center gap-3">
            <Volume2 className="w-5 h-5 shrink-0" />
            <input
              type="range"
              min="0"
              max="100"
              value={volume}
              onChange={(e) => onVolume(Number(e.target.value))}
              className="w-full accent-family-gold"
            />
            <span className="w-10 text-right font-bold tabular-nums">{volume}</span>
          </div>
        </section>

        <section className="glass rounded-2xl p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-widest text-family-gold font-bold">Music</p>
              <select
                className="mt-1 w-full bg-black/30 rounded-xl px-3 py-2 text-sm"
                value={song}
                onChange={(e) => setSong(e.target.value)}
              >
                <option value="">اختر أغنية</option>
                {(songs || []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <button className="touch-btn bg-family-teal rounded-full px-4" onClick={onSongToggle} disabled={!song}>
              {songOn ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3">
          <button className="touch-btn glass rounded-2xl p-4 flex flex-col items-center gap-2" onClick={() => onOpen('apps')}>
            <Gamepad2 className="w-8 h-8 text-family-gold" />
            <span className="font-black">التطبيقات</span>
          </button>
          <button className="touch-btn glass rounded-2xl p-4 flex flex-col items-center gap-2" onClick={() => onOpen('quran')}>
            <BookOpen className="w-8 h-8 text-family-gold" />
            <span className="font-black">القرآن</span>
          </button>
        </div>
      </div>
    </div>
  );
}
