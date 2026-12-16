import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I18nProvider } from './i18n';
import Home from './screens/Home';
import Applications from './screens/Applications';
import AppViewer from './screens/AppViewer';
import Quran from './screens/Quran';
import Settings from './screens/Settings';
import Listen from './screens/Listen';
import Videos from './screens/Videos';
import Photos from './screens/Photos';
import PhotoViewer from './components/PhotoViewer';
import Calendar from './screens/Calendar';
import VolumeDock from './components/VolumeDock';
import NavBar from './components/NavBar';
import VideoPlayer from './components/VideoPlayer';
import AlarmModal from './components/AlarmModal';
import { OskProvider } from './components/Osk';
import { IS_KIOSK, KIDS_APPS, LANG_KEY, RADIO_STATIONS } from './constants';
import { dateKey } from './dates';
import {
  getApps, getAudioStatus, getNow, getPhotos, getSongs, launchApp, playRadio, playSong, saveHubSettings,
  selectMosque, setDisplay, setVolume as postVolume, stopAudio,
} from './api';

const NOW_POLL_MS = 30_000;
const AUDIO_POLL_MS = 4_000;
const COMMAND_FRESH_MS = 20_000;

export default function App() {
  const [lang, setLangState] = useState(() => localStorage.getItem(LANG_KEY) || 'ar');
  const serverLang = useRef(null);
  const [screen, setScreen] = useState('home');
  const [data, setData] = useState(null);
  const [clock, setClock] = useState(() => new Date());
  const [audio, setAudio] = useState({ type: 'none' });
  const [volume, setVolumeState] = useState(50);
  const [apps, setApps] = useState(KIDS_APPS);
  const [songs, setSongs] = useState([]);
  const [activeApp, setActiveApp] = useState(null);
  const [appMessage, setAppMessage] = useState('');
  const [switchingMosque, setSwitchingMosque] = useState(false);
  const [video, setVideo] = useState(null);
  const [videoPaused, setVideoPaused] = useState(false);
  const [gallery, setGallery] = useState(null);
  const prevAudioType = useRef('none');
  const [alarm, setAlarm] = useState(null);
  const [asleep, setAsleep] = useState(false);
  const [timeoutOverride, setTimeoutOverride] = useState(null);
  const [calendarDay, setCalendarDay] = useState(null);
  const lastVolumeTouch = useRef(0);
  const volumeTimer = useRef(null);
  const preMuteVolume = useRef(50);
  const lastCommand = useRef(null);
  const lastActivity = useRef(Date.now());
  const asleepRef = useRef(false);

  const wake = useCallback(() => {
    lastActivity.current = Date.now();
    if (!asleepRef.current) return;
    asleepRef.current = false;
    setAsleep(false);
    setDisplay({ on: true }).catch(() => {});
  }, []);

  const sleep = useCallback(() => {
    if (!IS_KIOSK || asleepRef.current) return;
    asleepRef.current = true;
    setAsleep(true);
    setDisplay({ on: false }).catch(() => {});
  }, []);

  const handleCommand = useCallback((cmd) => {
    if (!cmd?.id || cmd.id === lastCommand.current) return;
    const first = lastCommand.current === null;
    lastCommand.current = cmd.id;
    if (first && Date.now() - cmd.id > COMMAND_FRESH_MS) return;
    if (cmd.type === 'alarm') {
      wake();
      setAlarm(cmd.payload);
    } else if (IS_KIOSK && cmd.type === 'video') {
      wake();
      setVideoPaused(false);
      setVideo(cmd.payload);
    } else if (IS_KIOSK && cmd.type === 'pauseMedia') {
      setVideoPaused(true);
    } else if (IS_KIOSK && cmd.type === 'resumeMedia') {
      setVideoPaused(false);
    } else if (IS_KIOSK && cmd.type === 'stopVideo') {
      setVideo(null);
      setVideoPaused(false);
    } else if (IS_KIOSK && cmd.type === 'photos') {
      wake();
      const ids = cmd.payload?.ids;
      getPhotos().then((res) => {
        const all = res.photos || [];
        const list = Array.isArray(ids) && ids.length
          ? ids.map((id) => all.find((p) => p.id === id)).filter(Boolean)
          : all;
        const index = Math.max(0, list.findIndex((p) => p.id === cmd.payload?.id));
        if (list.length) setGallery({ photos: list, index });
      }).catch(() => {});
    } else if (IS_KIOSK && cmd.type === 'stopPhotos') {
      setGallery(null);
    } else if (IS_KIOSK && cmd.type === 'wake') {
      wake();
    }
  }, [wake]);

  const setLang = useCallback((next) => {
    setLangState(next);
    localStorage.setItem(LANG_KEY, next);
    serverLang.current = next;
    saveHubSettings({ language: next }).catch(() => {});
  }, []);

  const refreshNow = useCallback(async () => {
    try {
      const next = await getNow();
      setData(next);
      const remoteLang = next?.settings?.language;
      if (remoteLang && remoteLang !== serverLang.current) {
        serverLang.current = remoteLang;
        setLangState(remoteLang);
        localStorage.setItem(LANG_KEY, remoteLang);
      }
    } catch {
      // keep the last snapshot while offline
    }
  }, []);

  const refreshAudio = useCallback(async () => {
    try {
      const status = await getAudioStatus();
      setAudio(status);
      if (status.volume && Date.now() - lastVolumeTouch.current > 3000) {
        setVolumeState(status.volume.level ?? 50);
      }
      if (status.type === 'azan' || status.type === 'alarm') wake();
      handleCommand(status.screen);
    } catch {
      // ignore transient errors
    }
  }, [wake, handleCommand]);

  const refreshAudioSoon = useCallback(() => {
    window.setTimeout(refreshAudio, 400);
    window.setTimeout(refreshAudio, 1800);
  }, [refreshAudio]);

  useEffect(() => {
    refreshNow();
    refreshAudio();
    getSongs().then((list) => setSongs(list || [])).catch(() => {});
    getApps().then((list) => { if (list?.length) setApps(list); }).catch(() => {});
    const nowId = window.setInterval(refreshNow, NOW_POLL_MS);
    const audioId = window.setInterval(refreshAudio, AUDIO_POLL_MS);
    const clockId = window.setInterval(() => setClock(new Date()), 1000);
    return () => {
      window.clearInterval(nowId);
      window.clearInterval(audioId);
      window.clearInterval(clockId);
    };
  }, [refreshNow, refreshAudio]);

  const savedTimeout = Number(data?.settings?.screenTimeout ?? 5);
  const screenTimeout = timeoutOverride ?? savedTimeout;
  const busyScreen = !!video || !!gallery || !!alarm || audio.type === 'azan' || audio.type === 'alarm';

  useEffect(() => {
    if (!IS_KIOSK) return undefined;
    const touch = () => { lastActivity.current = Date.now(); };
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    return () => {
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('keydown', touch, true);
    };
  }, []);

  useEffect(() => {
    if (!IS_KIOSK || !screenTimeout) return undefined;
    const id = window.setInterval(() => {
      if (busyScreen) {
        lastActivity.current = Date.now();
      } else if (Date.now() - lastActivity.current > screenTimeout * 60_000) {
        sleep();
      }
    }, 5_000);
    return () => window.clearInterval(id);
  }, [screenTimeout, busyScreen, sleep]);

  const onVolume = useCallback((level) => {
    lastVolumeTouch.current = Date.now();
    setVolumeState(level);
    window.clearTimeout(volumeTimer.current);
    volumeTimer.current = window.setTimeout(() => {
      postVolume(level).catch(() => {});
    }, 120);
  }, []);

  const onToggleMute = useCallback(() => {
    if (volume > 0) {
      preMuteVolume.current = volume;
      onVolume(0);
    } else {
      onVolume(preMuteVolume.current || 40);
    }
  }, [volume, onVolume]);

  useEffect(() => {
    if (!IS_KIOSK) return;
    const type = audio.type || 'none';
    const prev = prevAudioType.current;
    prevAudioType.current = type;
    if (prev === type) return;
    if (type === 'azan' || type === 'alarm') {
      setVideoPaused(true);
      return;
    }
    if (type !== 'none') {
      setVideo(null);
      setVideoPaused(false);
      return;
    }
    if (prev === 'azan' || prev === 'alarm') setVideoPaused(false);
  }, [audio.type]);

  const onPlayStation = useCallback(async (station) => {
    const isCurrent = audio.type === 'radio' && audio.data === station.url;
    if (!isCurrent) {
      setVideo(null);
      setVideoPaused(false);
    }
    await playRadio(station.url, isCurrent ? 'stop' : 'play', station.nameAr).catch(() => {});
    refreshAudioSoon();
  }, [audio, refreshAudioSoon]);

  const onPlaySong = useCallback(async (name) => {
    const isCurrent = audio.type === 'song' && audio.label === name;
    if (!isCurrent) {
      setVideo(null);
      setVideoPaused(false);
    }
    await playSong(name, isCurrent ? 'stop' : 'play').catch(() => {});
    refreshAudioSoon();
  }, [audio, refreshAudioSoon]);

  const onStop = useCallback(async () => {
    await stopAudio().catch(() => {});
    refreshAudioSoon();
  }, [refreshAudioSoon]);

  const mosques = useMemo(() => data?.mosques || [], [data?.mosques]);
  const selectedMosqueId = data?.settings?.mosque;
  const onSelectMosque = useCallback(async (id) => {
    setSwitchingMosque(true);
    try {
      await selectMosque(id);
      await refreshNow();
    } catch {
      // keep current mosque
    } finally {
      setSwitchingMosque(false);
    }
  }, [refreshNow]);

  const onSwitchMosque = useCallback(() => {
    if (mosques.length < 2 || switchingMosque) return;
    const idx = mosques.findIndex((m) => m.id === selectedMosqueId);
    onSelectMosque(mosques[(idx + 1) % mosques.length].id);
  }, [mosques, selectedMosqueId, switchingMosque, onSelectMosque]);

  const openApp = async (app) => {
    setActiveApp(app);
    setAppMessage('');
    if (app.kind === 'native') {
      try {
        const res = await launchApp(app.id);
        const body = res.data || {};
        if (body.status === 'not_installed') setAppMessage('appNotInstalled');
        else if (body.status === 'error') setAppMessage('appLaunchError');
      } catch {
        setAppMessage('appLaunchError');
      }
    }
    setScreen('viewer');
  };

  const onPlayVideo = useCallback((v) => {
    if (IS_KIOSK && audio.type !== 'none') stopAudio().catch(() => {});
    setVideo(v);
  }, [audio.type]);

  const onDismissAlarm = useCallback(() => {
    setAlarm(null);
    if (audio.type === 'alarm') stopAudio().then(refreshAudioSoon).catch(() => {});
  }, [audio.type, refreshAudioSoon]);

  const onOpenCalendar = useCallback((day) => {
    setCalendarDay(day);
    setScreen('calendar');
  }, []);

  const navigate = useCallback((next) => {
    if (next === 'calendar') setCalendarDay(dateKey(new Date()));
    setScreen(next);
  }, []);

  const station = audio.type === 'radio' ? RADIO_STATIONS.find((s) => s.url === audio.data) : null;
  const dockAudio = station ? { ...audio, label: lang === 'ar' ? station.nameAr : station.nameEn } : audio;
  let body;
  if (screen === 'apps') {
    body = <Applications now={clock} apps={apps} onOpen={openApp} />;
  } else if (screen === 'viewer') {
    body = <AppViewer app={activeApp} message={appMessage} onBack={() => setScreen('apps')} />;
  } else if (screen === 'quran') {
    body = <Quran now={clock} audio={audio} onChanged={() => { setVideo(null); setVideoPaused(false); refreshAudioSoon(); }} />;
  } else if (screen === 'listen') {
    body = (
      <Listen now={clock} audio={audio} songs={songs} onPlayStation={onPlayStation} onPlaySong={onPlaySong} />
    );
  } else if (screen === 'settings') {
    body = (
      <Settings
        now={clock}
        data={data}
        mosques={mosques}
        selectedMosqueId={selectedMosqueId}
        switchingMosque={switchingMosque}
        onSelectMosque={onSelectMosque}
        onSynced={refreshNow}
        output={audio.volume}
        onTimeoutChange={setTimeoutOverride}
        onSleepNow={sleep}
      />
    );
  } else if (screen === 'videos') {
    body = <Videos now={clock} onPlay={onPlayVideo} publicUrl={data?.settings?.publicUrl || window.location.origin} />;
  } else if (screen === 'photos') {
    body = (
      <Photos
        now={clock}
        publicUrl={data?.settings?.publicUrl || window.location.origin}
        onPlay={(list, index) => setGallery({ photos: list, index })}
      />
    );
  } else if (screen === 'calendar') {
    body = <Calendar key={calendarDay} now={clock} initialDay={calendarDay} onChanged={refreshNow} />;
  } else {
    body = (
      <Home
        now={clock}
        data={data}
        mosque={mosques.find((m) => m.id === selectedMosqueId) || mosques[0]}
        switchingMosque={switchingMosque}
        onSwitchMosque={onSwitchMosque}
        onOpenCalendar={onOpenCalendar}
      />
    );
  }

  const fullScreen = screen === 'viewer';

  if (asleep) {
    // Backlight is off; the first touch only wakes the screen and is swallowed here.
    return (
      <div
        className="fixed inset-0 bg-black cursor-none"
        onPointerDown={(e) => e.preventDefault()}
        onClick={wake}
      />
    );
  }

  return (
    <I18nProvider lang={lang} setLang={setLang}>
      <OskProvider>
        <div className="family-bg app-root w-full flex flex-col" translate="no">
          <div className="flex-1 min-h-0 flex">
            {!fullScreen && <NavBar variant="rail" screen={screen} onNavigate={navigate} />}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">{body}</div>
          </div>
          {!fullScreen && (
            <>
              <NavBar variant="bottom" screen={screen} onNavigate={navigate} />
              <VolumeDock
                audio={dockAudio}
                volume={volume}
                muted={volume === 0}
                onVolume={onVolume}
                onToggleMute={onToggleMute}
                onStop={onStop}
              />
            </>
          )}
        </div>
        <VideoPlayer video={video} paused={videoPaused} onClose={() => { setVideo(null); setVideoPaused(false); }} />
        {gallery && (
          <PhotoViewer
            photos={gallery.photos}
            startIndex={gallery.index || 0}
            onClose={() => setGallery(null)}
          />
        )}
        {alarm && <AlarmModal alarm={alarm} onDismiss={onDismissAlarm} />}
      </OskProvider>
    </I18nProvider>
  );
}
