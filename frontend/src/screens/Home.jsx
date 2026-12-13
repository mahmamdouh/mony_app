import { useRef } from 'react';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import PrayerCard from '../components/PrayerCard';
import WeatherCard from '../components/WeatherCard';

export default function Home({ now, data, mosque, switchingMosque, onSwitchMosque }) {
  const scrollRef = useRef(null);
  useDragScroll(scrollRef);

  return (
    <>
      <Header now={now} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="grid gap-3 md:grid-cols-[1.15fr_1fr]">
          <PrayerCard
            prayers={data?.prayers}
            iqama={data?.iqama}
            jumua={data?.jumua}
            now={now}
            mosque={mosque}
            switching={switchingMosque}
            onSwitchMosque={onSwitchMosque}
          />
          <WeatherCard weather={data?.weather} />
        </div>
      </main>
    </>
  );
}
