import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I18nProvider } from './i18n';
import Home from './screens/Home';
import Applications from './screens/Applications';
import AppViewer from './screens/AppViewer';
import Quran from './screens/Quran';
import Settings from './screens/Settings';
import Listen from './screens/Listen';
import VolumeDock from './components/VolumeDock';
import NavBar from './components/NavBar';
import { KIDS_APPS, LANG_KEY, RADIO_STATIONS } from './constants';
import {
  getApps, getAudioStatus, getNow, getSongs, launchApp, playRadio, playSong, saveHubSettings,
  selectMosque, setVolume as postVolume, stopAudio,
} from './api';

const NOW_POLL_MS = 30_000;
const AUDIO_POLL_MS = 4_000;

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
  const lastVolumeTouch = useRef(0);
  const volumeTimer = useRef(null);
  const preMuteVolume = useRef(50);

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
    } catch {
      // ignore transient errors
    }
  }, []);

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

  const onPlayStation = useCallback(async (station) => {
    const isCurrent = audio.type === 'radio' && audio.data === station.url;
    await playRadio(station.url, isCurrent ? 'stop' : 'play', station.nameAr).catch(() => {});
    refreshAudioSoon();
  }, [audio, refreshAudioSoon]);

  const onPlaySong = useCallback(async (name) => {
    const isCurrent = audio.type === 'song' && audio.label === name;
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

  const station = audio.type === 'radio' ? RADIO_STATIONS.find((s) => s.url === audio.data) : null;
  const dockAudio = station ? { ...audio, label: lang === 'ar' ? station.nameAr : station.nameEn } : audio;
  let body;
  if (screen === 'apps') {
    body = <Applications now={clock} apps={apps} onOpen={openApp} />;
  } else if (screen === 'viewer') {
    body = <AppViewer app={activeApp} message={appMessage} onBack={() => setScreen('apps')} />;
  } else if (screen === 'quran') {
    body = <Quran now={clock} audio={audio} onChanged={refreshAudioSoon} />;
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
      />
    );
  } else {
    body = (
      <Home
        now={clock}
        data={data}
        mosque={mosques.find((m) => m.id === selectedMosqueId) || mosques[0]}
        switchingMosque={switchingMosque}
        onSwitchMosque={onSwitchMosque}
      />
    );
  }

  const fullScreen = screen === 'viewer';

  return (
    <I18nProvider lang={lang} setLang={setLang}>
      <div className="family-bg app-root w-full flex flex-col" translate="no">
        <div className="flex-1 min-h-0 flex">
          {!fullScreen && <NavBar variant="rail" screen={screen} onNavigate={setScreen} />}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">{body}</div>
        </div>
        {!fullScreen && (
          <>
            <NavBar variant="bottom" screen={screen} onNavigate={setScreen} />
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
    </I18nProvider>
  );
}
