import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Clapperboard, Globe, Loader2, MoreVertical, Pencil, Play, Plus, Smartphone, Square, Trash2, Tv, Upload, X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { TextField } from '../components/Osk';
import { Notice, Sheet, SmallButton } from '../components/SettingsParts';
import { IS_KIOSK } from '../constants';
import { deleteVideo, errorText, getVideos, showOnScreen, updateVideo, uploadVideo } from '../api';

export const UNCATEGORIZED = '__none__';

export function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 min-h-[40px] rounded-full px-4 font-bold text-sm transition active:scale-95 ${
        active ? 'bg-family-gold text-family-ink' : 'bg-white/[0.08] ring-1 ring-white/10'
      }`}
    >
      {children}
    </button>
  );
}

export function CategoryPicker({ categories, value, onChange }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const commit = (next) => {
    const clean = (next ?? name).trim();
    if (clean) onChange(clean);
    setAdding(false);
    setName('');
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-bold text-white/70">{t('category')}</span>
      <div className="flex flex-wrap gap-1.5">
        <Chip active={!value} onClick={() => onChange('')}>{t('uncategorized')}</Chip>
        {categories.map((c) => <Chip key={c} active={value === c} onClick={() => onChange(c)}>{c}</Chip>)}
        {value && !categories.includes(value) && <Chip active>{value}</Chip>}
        <Chip onClick={() => setAdding(true)}><Plus className="w-4 h-4 inline -mt-0.5" /> {t('newCategory')}</Chip>
      </div>
      {adding && (
        <div className="flex gap-2">
          <div className="flex-1"><TextField value={name} onChange={setName} placeholder={t('newCategory')} onDone={commit} /></div>
          <SmallButton tone="primary" onClick={() => commit()}><Check className="w-4 h-4" /></SmallButton>
        </div>
      )}
    </div>
  );
}

function UploadPanel({ categories, onUploaded }) {
  const { t } = useI18n();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [category, setCategory] = useState('');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  const start = async () => {
    setError('');
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      try {
        setProgress({ index: i, value: 0 });
        await uploadVideo(f.file, { title: f.title, category }, (value) => setProgress({ index: i, value }));
      } catch (err) {
        setError(`${f.file.name}: ${errorText(err, t('uploadFailed'))}`);
        break;
      }
    }
    setProgress(null);
    setFiles([]);
    if (inputRef.current) inputRef.current.value = '';
    onUploaded();
  };

  return (
    <section className="card p-3 flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2 font-black"><Upload className="w-5 h-5 text-family-teal" />{t('uploadVideos')}</h2>
      <p className="text-xs text-white/60 -mt-1.5">{t('uploadHint')}</p>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => setFiles(Array.from(e.target.files || []).map((file) => ({
          file, title: file.name.replace(/\.[^.]+$/, ''),
        })))}
      />
      <SmallButton onClick={() => inputRef.current?.click()} disabled={!!progress}>
        <Plus className="w-4 h-4" />{t('chooseFiles')}
      </SmallButton>
      {files.length > 0 && (
        <>
          {files.map((f, i) => (
            <div key={f.file.name + i} className="flex flex-col gap-1">
              <TextField
                value={f.title}
                onChange={(title) => setFiles((list) => list.map((x, j) => (j === i ? { ...x, title } : x)))}
                placeholder={t('title')}
              />
              {progress && progress.index === i && (
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full bg-family-teal transition-all" style={{ width: `${Math.round(progress.value * 100)}%` }} />
                </div>
              )}
              {progress && progress.index > i && <span className="text-xs text-emerald-300 font-bold">✓</span>}
            </div>
          ))}
          <CategoryPicker categories={categories} value={category} onChange={setCategory} />
          <SmallButton tone="gold" onClick={start} disabled={!!progress}>
            {progress ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {progress ? `${t('uploading')} ${progress.index + 1}/${files.length} · ${Math.round(progress.value * 100)}%` : t('uploadVideos')}
          </SmallButton>
        </>
      )}
      <Notice>{error}</Notice>
    </section>
  );
}

function VideoSheet({ video, categories, onClose, onChanged, onPlayHere }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(video.title);
  const [category, setCategory] = useState(video.category || '');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [cast, setCast] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    try {
      await updateVideo(video.id, { title, category });
      onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err, t('uploadFailed')));
    }
  };
  const remove = async () => {
    await deleteVideo(video.id).catch(() => {});
    onChanged();
    onClose();
  };
  const playOnScreen = async () => {
    try {
      await showOnScreen({ type: 'video', videoId: video.id });
      setCast(true);
    } catch (err) {
      setError(errorText(err, t('uploadFailed')));
    }
  };

  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 font-black text-lg truncate" dir="auto">{video.title}</p>
        <button type="button" onClick={onClose} className="touch-btn rounded-full flex items-center justify-center bg-white/10"><X className="w-5 h-5" /></button>
      </div>
      {!editing ? (
        <div className="grid grid-cols-2 gap-2">
          {!IS_KIOSK && (
            cast ? (
              <SmallButton tone="danger" className="col-span-2" onClick={() => { showOnScreen({ type: 'stopVideo' }).catch(() => {}); setCast(false); }}>
                <Square className="w-4 h-4" />{t('stopOnScreen')}
              </SmallButton>
            ) : (
              <SmallButton tone="gold" className="col-span-2" onClick={playOnScreen}><Tv className="w-5 h-5" />{t('playOnScreen')}</SmallButton>
            )
          )}
          {cast && <p className="col-span-2 text-sm text-emerald-300 font-bold text-center">{t('sentToScreen')}</p>}
          <SmallButton tone="primary" className="col-span-2" onClick={() => { onPlayHere(video); onClose(); }}>
            {IS_KIOSK ? <Play className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}{IS_KIOSK ? t('play') : t('playHere')}
          </SmallButton>
          <SmallButton onClick={() => setEditing(true)}><Pencil className="w-4 h-4" />{t('edit')}</SmallButton>
          {confirm ? (
            <SmallButton tone="danger" onClick={remove}><Trash2 className="w-4 h-4" />{t('confirmDelete')}</SmallButton>
          ) : (
            <SmallButton tone="danger" onClick={() => setConfirm(true)}><Trash2 className="w-4 h-4" />{t('delete')}</SmallButton>
          )}
        </div>
      ) : (
        <>
          <TextField value={title} onChange={setTitle} placeholder={t('title')} label={t('title')} />
          <CategoryPicker categories={categories} value={category} onChange={setCategory} />
          <div className="flex gap-2">
            <SmallButton tone="primary" className="flex-1" onClick={save}><Check className="w-4 h-4" />{t('save')}</SmallButton>
            <SmallButton onClick={() => setEditing(false)}>{t('cancel')}</SmallButton>
          </div>
        </>
      )}
      <Notice>{error}</Notice>
    </Sheet>
  );
}

export default function Videos({ now, onPlay, publicUrl }) {
  const { t } = useI18n();
  const [videos, setVideos] = useState([]);
  const [categories, setCategories] = useState([]);
  const [filter, setFilter] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(null);
  const scrollRef = useRef(null);
  const chipsRef = useRef(null);
  useDragScroll(scrollRef);
  useDragScroll(chipsRef, 'x');

  const load = useCallback(() => {
    getVideos().then((res) => {
      setVideos(res.videos || []);
      setCategories(res.categories || []);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  useEffect(() => { load(); }, [load]);

  const hasUncategorized = videos.some((v) => !v.category);
  const shown = useMemo(() => videos.filter((v) => {
    if (filter === null) return true;
    if (filter === UNCATEGORIZED) return !v.category;
    return v.category === filter;
  }), [videos, filter]);

  return (
    <>
      <Header now={now} title={t('videos')} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-3">
        {(categories.length > 0 || hasUncategorized) && (
          <div ref={chipsRef} className="flex gap-1.5 overflow-x-auto touch-pan-x -mx-3 px-3">
            <Chip active={filter === null} onClick={() => setFilter(null)}>{t('allVideos')}</Chip>
            {categories.map((c) => <Chip key={c} active={filter === c} onClick={() => setFilter(c)}>{c}</Chip>)}
            {hasUncategorized && categories.length > 0 && (
              <Chip active={filter === UNCATEGORIZED} onClick={() => setFilter(UNCATEGORIZED)}>{t('uncategorized')}</Chip>
            )}
          </div>
        )}

        {loaded && videos.length === 0 && (
          <div className="card p-6 flex flex-col items-center gap-2 text-center">
            <Clapperboard className="w-12 h-12 text-family-gold" />
            <p className="font-black text-lg">{t('noVideos')}</p>
            {IS_KIOSK && (
              <>
                <p className="text-sm text-white/65">{t('uploadFromPhone')}</p>
                <p className="flex items-center gap-2 text-lg font-black text-family-gold" dir="ltr"><Globe className="w-5 h-5" />{publicUrl}</p>
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {shown.map((v) => (
            <div key={v.id} className="relative rounded-2xl overflow-hidden bg-black/40 ring-1 ring-white/10 shadow-lg">
              <button
                type="button"
                onClick={() => (IS_KIOSK ? onPlay(v) : setSheet(v))}
                className="block w-full text-start active:scale-[0.98] transition"
              >
                <div className="relative aspect-video bg-black">
                  <video src={`${v.url}#t=2`} preload="metadata" muted playsInline className="w-full h-full object-cover pointer-events-none" />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-11 h-11 rounded-full bg-black/55 ring-2 ring-white/70 flex items-center justify-center">
                      <Play className="w-5 h-5 fill-white ms-0.5" />
                    </span>
                  </span>
                </div>
                <div className="px-2.5 py-1.5">
                  <p className="font-bold text-sm truncate" dir="auto">{v.title}</p>
                  <p className="text-[11px] text-white/50 truncate">{v.category || t('uncategorized')}</p>
                </div>
              </button>
              {IS_KIOSK && (
                <button
                  type="button"
                  onClick={() => setSheet(v)}
                  aria-label={t('edit')}
                  className="absolute top-1 end-1 w-10 h-10 rounded-full bg-black/55 flex items-center justify-center"
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {!IS_KIOSK && (
          <UploadPanel categories={categories} onUploaded={load} />
        )}
      </main>
      {sheet && (
        <VideoSheet
          video={sheet}
          categories={categories}
          onClose={() => setSheet(null)}
          onChanged={load}
          onPlayHere={onPlay}
        />
      )}
    </>
  );
}
