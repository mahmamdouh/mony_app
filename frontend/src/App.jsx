import { useCallback, useEffect, useState } from 'react';
import Screensaver from './screens/Screensaver';
import Home from './screens/Home';
import Applications from './screens/Applications';
import AppViewer from './screens/AppViewer';
import Quran from './screens/Quran';
import Settings from './screens/Settings';
import useIdle from './hooks/useIdle';
import { IDLE_KEY, IDLE_MS_DEFAULT, KIDS_APPS, RADIO_STATIONS } from './constants';
import { getApps, getNow, getSongs, getVolume, launchApp, playRadio, playSong, setVolume as postVolume, stopAudio } from './api';

export default function App() {
  const [screen, setScreen] = useState('screensaver');
  const [now, setNow] = useState(null);
  const [apps, setApps] = useState(KIDS_APPS);
  const [activeApp, setActiveApp] = useState(null);
  const [appMessage, setAppMessage] = useState('');
  const [radioIndex, setRadioIndex] = useState(0);
  const [radioOn, setRadioOn] = useState(false);
  const [volume, setVolume] = useState(50);
  const [songs, setSongs] = useState([]);
  const [song, setSong] = useState('');
  const [songOn, setSongOn] = useState(false);
  const [idleMs, setIdleMs] = useState(() => {
    const stored = Number(localStorage.getItem(IDLE_KEY));
    return stored >= 15000 ? stored : IDLE_MS_DEFAULT;
  });

  const goScreensaver = useCallback(() => setScreen('screensaver'), []);
  useIdle(idleMs, goScreensaver, screen !== 'screensaver');

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const data = await getNow();
        if (alive) {
          setNow(data);
          if (data.nextPrayer?.seconds > 0) {
            data.nextPrayer.seconds -= 0;
          }
        }
      } catch {
        // keep last snapshot
      }
    };
    tick();
    const id = window.setInterval(tick, 15000);
    const clock = window.setInterval(() => {
      setNow((prev) => {
        if (!prev) return prev;
        const d = new Date();
        const next = { ...prev, clock: d.toTimeString().slice(0, 8) };
        if (prev.nextPrayer?.seconds > 0) {
          next.nextPrayer = { ...prev.nextPrayer, seconds: prev.nextPrayer.seconds - 1 };
        }
        return next;
      });
    }, 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
      window.clearInterval(clock);
    };
  }, []);

  useEffect(() => {
    getVolume().then((v) => setVolume(v.level ?? 50)).catch(() => {});
    getSongs().then((list) => {
      setSongs(list || []);
      if (list?.[0]) setSong(list[0]);
    }).catch(() => {});
    getApps().then((list) => { if (list?.length) setApps(list); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!radioOn) return undefined;
    playRadio(RADIO_STATIONS[radioIndex].url, 'play').catch(() => {});
    return undefined;
  }, [radioIndex]);

  const onRadioToggle = async () => {
    const next = !radioOn;
    setRadioOn(next);
    setSongOn(false);
    const station = RADIO_STATIONS[radioIndex];
    await playRadio(station.url, next ? 'play' : 'stop');
  };

  const onSongToggle = async () => {
    if (!song) return;
    const next = !songOn;
    setSongOn(next);
    setRadioOn(false);
    await playSong(song, next ? 'play' : 'stop');
  };

  const onVolume = async (level) => {
    setVolume(level);
    try {
      await postVolume(level);
    } catch {
      // ignore
    }
  };

  const openApp = async (app) => {
    setActiveApp(app);
    setAppMessage('');
    if (app.kind === 'native') {
      try {
        const res = await launchApp(app.id);
        const body = res.data || {};
        if (body.status === 'not_installed') {
          setAppMessage('التطبيق غير مثبت على الراسبيري باي بعد.');
        } else if (body.status === 'error') {
          setAppMessage(body.message || 'تعذر التشغيل');
        }
      } catch {
        setAppMessage('تعذر تشغيل التطبيق الأصلي من هذا الجهاز.');
      }
    }
    setScreen('viewer');
  };

  if (screen === 'screensaver') {
    return <Screensaver now={now} onWake={() => setScreen('home')} />;
  }
  if (screen === 'apps') {
    return <Applications apps={apps} onBack={() => setScreen('home')} onOpen={openApp} />;
  }
  if (screen === 'viewer') {
    return <AppViewer app={activeApp} message={appMessage} onBack={() => setScreen('apps')} />;
  }
  if (screen === 'quran') {
    return <Quran onBack={() => { stopAudio().catch(() => {}); setScreen('home'); }} />;
  }
  if (screen === 'settings') {
    return <Settings onBack={() => setScreen('home')} idleMs={idleMs} setIdleMs={setIdleMs} />;
  }

  return (
    <Home
      now={now}
      radioIndex={radioIndex}
      setRadioIndex={setRadioIndex}
      radioOn={radioOn}
      onRadioToggle={onRadioToggle}
      volume={volume}
      onVolume={onVolume}
      songs={songs}
      song={song}
      setSong={setSong}
      songOn={songOn}
      onSongToggle={onSongToggle}
      onOpen={(id) => {
        if (id === 'quran') {
          stopAudio().catch(() => {});
          setRadioOn(false);
          setSongOn(false);
        }
        setScreen(id);
      }}
    />
  );
}
