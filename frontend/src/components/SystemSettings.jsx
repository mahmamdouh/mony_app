import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bluetooth, BluetoothConnected, Loader2, Lock, MonitorSmartphone, Moon, RefreshCw, Speaker, Sun, Trash2,
  Wifi, WifiHigh, WifiLow, WifiZero,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { IS_KIOSK } from '../constants';
import {
  bluetoothAction, connectWifi, errorText, forgetWifi, getBluetooth, getDisplay, getWifi, scanBluetooth, scanWifi,
  setDisplay,
} from '../api';
import { Choice, Notice, Section, SmallButton } from './SettingsParts';
import { TextField } from './Osk';

const isAgentMissing = (err) => err?.response?.status === 503;

function SignalIcon({ signal }) {
  const Icon = signal >= 70 ? Wifi : signal >= 45 ? WifiHigh : signal >= 20 ? WifiLow : WifiZero;
  return <Icon className="w-5 h-5 shrink-0" />;
}

export function WifiSection() {
  const { t } = useI18n();
  const [status, setStatus] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await scanWifi();
      setStatus(res.status);
      setNetworks(res.networks || []);
    } catch (err) {
      if (isAgentMissing(err)) setMissing(true);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    getWifi().then(setStatus).catch((err) => { if (isAgentMissing(err)) setMissing(true); });
    scan();
  }, [scan]);

  const pick = (net) => {
    setError('');
    setPassword('');
    setSelected(selected === net.ssid ? null : net.ssid);
  };

  const connect = async (net) => {
    setBusy(true);
    setError('');
    try {
      const st = await connectWifi(net.ssid, password || null);
      setStatus(st);
      setSelected(null);
      setPassword('');
      scan();
    } catch (err) {
      setError(errorText(err, t('connectFailed')));
    } finally {
      setBusy(false);
    }
  };

  const forget = async (net) => {
    setBusy(true);
    try {
      await forgetWifi(net.ssid);
      setSelected(null);
      scan();
    } catch (err) {
      setError(errorText(err, t('connectFailed')));
    } finally {
      setBusy(false);
    }
  };

  const connectedLine = status?.ssid && status?.state === 'connected'
    ? `${t('connected')}: ${status.ssid}${status.ip ? ` · ${status.ip}` : ''}`
    : t('notConnected');

  return (
    <Section
      icon={Wifi}
      title={t('wifi')}
      hint={missing ? t('agentMissing') : connectedLine}
      action={(
        <SmallButton onClick={scan} disabled={scanning || missing}>
          <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />{scanning ? t('scanning') : t('scan')}
        </SmallButton>
      )}
    >
      {!missing && (
        <div className="flex flex-col gap-1.5">
          {networks.length === 0 && !scanning && <p className="text-sm text-white/55">{t('noNetworks')}</p>}
          {networks.map((net) => {
            const open = selected === net.ssid;
            const needsPassword = net.secure && !net.known;
            return (
              <div key={net.ssid} className={`rounded-2xl ${open ? 'bg-white/[0.09] ring-1 ring-family-gold/40' : 'bg-white/[0.05]'}`}>
                <button
                  type="button"
                  onClick={() => pick(net)}
                  className="w-full min-h-[48px] px-3 flex items-center gap-2.5 text-start"
                >
                  <SignalIcon signal={net.signal} />
                  <span className="flex-1 min-w-0 truncate font-bold" dir="auto">{net.ssid}</span>
                  {net.inUse && <span className="text-[11px] font-black rounded-full bg-emerald-400/20 text-emerald-200 px-2 py-0.5">{t('connected')}</span>}
                  {!net.inUse && net.known && <span className="text-[11px] font-bold text-white/55">{t('savedNetwork')}</span>}
                  {net.secure ? <Lock className="w-4 h-4 text-white/50" /> : <span className="text-[11px] text-white/45">{t('openNetwork')}</span>}
                </button>
                {open && (
                  <div className="px-3 pb-3 flex flex-col gap-2">
                    {needsPassword && (
                      <TextField
                        type="password"
                        value={password}
                        onChange={setPassword}
                        label={t('password')}
                        placeholder={t('password')}
                        onDone={() => password && connect(net)}
                      />
                    )}
                    <div className="flex gap-2">
                      {!net.inUse && (
                        <SmallButton tone="primary" className="flex-1" onClick={() => connect(net)} disabled={busy || (needsPassword && password.length < 8)}>
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
                          {busy ? t('connecting') : t('connect')}
                        </SmallButton>
                      )}
                      {net.known && (
                        <SmallButton tone="danger" onClick={() => forget(net)} disabled={busy}>
                          <Trash2 className="w-4 h-4" />{t('forget')}
                        </SmallButton>
                      )}
                    </div>
                    <Notice>{error}</Notice>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

export function BluetoothSection({ output }) {
  const { t } = useI18n();
  const [devices, setDevices] = useState([]);
  const [audio, setAudio] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [busyMac, setBusyMac] = useState(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);

  const apply = (res) => {
    setDevices(res.devices || []);
    if (res.audio) setAudio(res.audio);
  };

  useEffect(() => {
    getBluetooth().then(apply).catch((err) => { if (isAgentMissing(err)) setMissing(true); });
  }, []);

  const scan = async () => {
    setScanning(true);
    setError('');
    try {
      apply(await scanBluetooth());
    } catch (err) {
      if (isAgentMissing(err)) setMissing(true);
    } finally {
      setScanning(false);
    }
  };

  const act = async (action, mac) => {
    setBusyMac(mac);
    setError('');
    try {
      apply(await bluetoothAction(action, mac));
    } catch (err) {
      setError(errorText(err, t('btFailed')));
    } finally {
      setBusyMac(null);
    }
  };

  const current = output || audio;
  const onBluetooth = current?.output === 'bluetooth';

  return (
    <Section
      icon={Bluetooth}
      title={t('bluetooth')}
      hint={missing ? t('agentMissing') : t('bluetoothHint')}
      action={(
        <SmallButton onClick={scan} disabled={scanning || missing}>
          <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />{scanning ? t('scanning') : t('searchDevices')}
        </SmallButton>
      )}
    >
      {!missing && (
        <>
          <div className="flex items-center gap-2 rounded-2xl bg-black/25 px-3 py-2 text-sm font-bold">
            {onBluetooth ? <BluetoothConnected className="w-5 h-5 text-sky-300" /> : <Speaker className="w-5 h-5 text-family-gold" />}
            <span className="text-white/60">{t('soundOutput')}:</span>
            <span className="truncate">{onBluetooth ? (current.outputName || t('outputBluetooth')) : t('outputUsb')}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {devices.length === 0 && !scanning && <p className="text-sm text-white/55">{t('noDevices')}</p>}
            {devices.map((d) => {
              const busy = busyMac === d.mac;
              return (
                <div key={d.mac} className="rounded-2xl bg-white/[0.05] min-h-[52px] px-3 py-1.5 flex items-center gap-2.5">
                  {d.connected ? <BluetoothConnected className="w-5 h-5 text-sky-300 shrink-0" /> : <Bluetooth className="w-5 h-5 text-white/60 shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="font-bold truncate" dir="auto">{d.name}</p>
                    <p className="text-[11px] text-white/50">
                      {d.connected ? t('connected') : d.paired ? t('paired') : d.mac}
                    </p>
                  </div>
                  {d.connected ? (
                    <SmallButton onClick={() => act('disconnect', d.mac)} disabled={!!busyMac}>
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('disconnect')}
                    </SmallButton>
                  ) : (
                    <SmallButton tone="primary" onClick={() => act('connect', d.mac)} disabled={!!busyMac}>
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? t('connecting') : t('connect')}
                    </SmallButton>
                  )}
                  {d.paired && (
                    <SmallButton tone="danger" onClick={() => act('remove', d.mac)} disabled={!!busyMac} className="px-2.5">
                      <Trash2 className="w-4 h-4" />
                    </SmallButton>
                  )}
                </div>
              );
            })}
          </div>
          <Notice>{error}</Notice>
        </>
      )}
    </Section>
  );
}

const TIMEOUTS = [1, 2, 5, 10, 30, 0];

export function DisplaySection({ onTimeoutChange, onSleepNow }) {
  const { t } = useI18n();
  const [display, setDisplayState] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    getDisplay().then(setDisplayState).catch(() => {});
  }, []);

  const setBrightness = (value) => {
    setDisplayState((d) => ({ ...d, brightness: value }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDisplay({ brightness: value }).catch(() => {}), 150);
  };

  const setTimeoutMinutes = (minutes) => {
    setDisplayState((d) => ({ ...d, screenTimeout: minutes }));
    onTimeoutChange?.(minutes);
    setDisplay({ screenTimeout: minutes }).catch(() => {});
  };

  const brightness = display?.brightness ?? 100;

  return (
    <Section icon={MonitorSmartphone} title={t('display')}>
      {display?.available !== false && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-bold text-white/75">{t('brightness')}</span>
          <div className="flex items-center gap-3" dir="ltr">
            <Moon className="w-5 h-5 text-white/60 shrink-0" />
            <input
              type="range"
              min="5"
              max="100"
              step="5"
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="vol-range flex-1"
              style={{ '--vol': `${brightness}%` }}
              data-no-drag
            />
            <Sun className="w-6 h-6 text-family-gold shrink-0" />
            <span className="w-11 text-end font-black tabular-nums">{brightness}%</span>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-bold text-white/75">{t('screenOff')}</span>
        <span className="text-xs text-white/50 -mt-1">{t('screenOffHint')}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {TIMEOUTS.map((m) => (
            <Choice key={m} active={(display?.screenTimeout ?? 5) === m} onClick={() => setTimeoutMinutes(m)}>
              {m === 0 ? t('never') : `${m} ${t('min')}`}
            </Choice>
          ))}
        </div>
      </div>
      {IS_KIOSK && (
        <SmallButton onClick={onSleepNow}>
          <Moon className="w-4 h-4" />{t('turnOffNow')}
        </SmallButton>
      )}
    </Section>
  );
}
