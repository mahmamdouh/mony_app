import { useRef } from 'react';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import PrayerCard from '../components/PrayerCard';
import WeatherCard from '../components/WeatherCard';
import AgendaCard from '../components/AgendaCard';

export default function Home({ now, data, mosque, switchingMosque, onSwitchMosque, onOpenCalendar }) {
  const scrollRef = useRef(null);
  useDragScroll(scrollRef);

  return (
    <>
      <Header now={now} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="grid gap-3 md:grid-cols-[1.15fr_1fr] items-start">
          <PrayerCard
            prayers={data?.prayers}
            iqama={data?.iqama}
            jumua={data?.jumua}
            now={now}
            mosque={mosque}
            switching={switchingMosque}
            onSwitchMosque={onSwitchMosque}
          />
          <div className="flex flex-col gap-3 min-w-0">
            <WeatherCard weather={data?.weather} compact />
            <AgendaCard agenda={data?.agenda} now={now} onOpen={onOpenCalendar} />
          </div>
        </div>
      </main>
    </>
  );
}
