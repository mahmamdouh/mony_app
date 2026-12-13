import DatePrayerWeather from '../components/DatePrayerWeather';

export default function Screensaver({ now, onWake }) {
  return (
    <button
      type="button"
      className="family-bg h-full w-full text-left p-3 sm:p-6 flex flex-col justify-end"
      onClick={onWake}
      onTouchStart={onWake}
    >
      <div className="max-w-3xl w-full mx-auto">
        <p className="text-family-gold font-black tracking-[0.2em] uppercase text-xs mb-2">Elmohtady Family</p>
        <DatePrayerWeather now={now} />
        <p className="mt-3 text-center text-sm opacity-80">المس الشاشة للمتابعة</p>
      </div>
    </button>
  );
}
