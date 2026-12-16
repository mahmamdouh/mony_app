import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Globe, Images, Loader2, MoreVertical, Pencil, Play, Square, Trash2, Tv, Upload, X } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { TextField } from '../components/Osk';
import { Notice, Sheet, SmallButton } from '../components/SettingsParts';
import { IS_KIOSK } from '../constants';
import { deletePhoto, errorText, getPhotos, showOnScreen, updatePhoto, uploadPhoto } from '../api';
import { CategoryPicker, Chip, UNCATEGORIZED } from './Videos';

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
        await uploadPhoto(f.file, { title: f.title, category }, (value) => setProgress({ index: i, value }));
      } catch (err) {
        setError(`${f.file.name}: ${errorText(err, t('photoUploadFailed'))}`);
        break;
      }
    }
    setProgress(null);
    setFiles([]);
    if (inputRef.current) inputRef.current.value = '';
    onUploaded();
  };

  return (
    <section className="card p-3 flex flex-col gap-2">
      <h2 className="flex items-center gap-2 font-black"><Upload className="w-5 h-5 text-family-teal" />{t('uploadPhotos')}</h2>
      <p className="text-sm text-white/65">{t('uploadPhotoHint')}</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="text-sm"
        onChange={(e) => {
          const list = Array.from(e.target.files || []).map((file) => ({
            file,
            title: file.name.replace(/\.[^.]+$/, ''),
          }));
          setFiles(list);
          setError('');
        }}
      />
      <CategoryPicker categories={categories} value={category} onChange={setCategory} />
      {!!files.length && (
        <SmallButton tone="primary" onClick={start} disabled={!!progress}>
          {progress
            ? <><Loader2 className="w-4 h-4 animate-spin" />{t('uploading')} {progress.index + 1}/{files.length}</>
            : <><Upload className="w-4 h-4" />{t('uploadPhotos')}</>}
        </SmallButton>
      )}
      <Notice>{error}</Notice>
    </section>
  );
}

function PhotoSheet({ photo, categories, shown, onClose, onChanged, onPlayHere }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(photo.title);
  const [category, setCategory] = useState(photo.category || '');
  const [confirm, setConfirm] = useState(false);
  const [cast, setCast] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    try {
      await updatePhoto(photo.id, { title, category });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(errorText(err, t('photoUploadFailed')));
    }
  };
  const remove = async () => {
    await deletePhoto(photo.id).catch(() => {});
    onChanged();
    onClose();
  };
  const playOnScreen = async () => {
    try {
      await showOnScreen({ type: 'photos', photoId: photo.id, ids: shown.map((p) => p.id) });
      setCast(true);
      setError('');
    } catch (err) {
      setError(errorText(err, t('photoUploadFailed')));
    }
  };

  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 font-black text-lg truncate" dir="auto">{photo.title}</p>
        <button type="button" onClick={onClose} className="touch-btn rounded-full flex items-center justify-center bg-white/10"><X className="w-5 h-5" /></button>
      </div>
      <img src={photo.url} alt="" className="w-full max-h-48 object-contain rounded-2xl bg-black/40" />
      {!editing ? (
        <div className="grid grid-cols-2 gap-2">
          {!IS_KIOSK && (
            cast ? (
              <SmallButton tone="danger" className="col-span-2" onClick={() => { showOnScreen({ type: 'stopPhotos' }).catch(() => {}); setCast(false); }}>
                <Square className="w-4 h-4" />{t('stopOnScreen')}
              </SmallButton>
            ) : (
              <SmallButton tone="gold" className="col-span-2" onClick={playOnScreen}><Tv className="w-5 h-5" />{t('playOnScreen')}</SmallButton>
            )
          )}
          {cast && <p className="col-span-2 text-sm text-emerald-300 font-bold text-center">{t('sentToScreen')}</p>}
          <SmallButton tone="primary" className="col-span-2" onClick={() => { onPlayHere(photo); onClose(); }}>
            <Play className="w-5 h-5" />{IS_KIOSK ? t('slideshow') : t('playHere')}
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

export default function Photos({ now, onPlay, publicUrl }) {
  const { t } = useI18n();
  const [photos, setPhotos] = useState([]);
  const [categories, setCategories] = useState([]);
  const [filter, setFilter] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(null);
  const scrollRef = useRef(null);
  const chipsRef = useRef(null);
  useDragScroll(scrollRef);
  useDragScroll(chipsRef, 'x');

  const load = useCallback(() => {
    getPhotos().then((res) => {
      setPhotos(res.photos || []);
      setCategories(res.categories || []);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  useEffect(() => { load(); }, [load]);

  const hasUncategorized = photos.some((p) => !p.category);
  const shown = useMemo(() => photos.filter((p) => {
    if (filter === null) return true;
    if (filter === UNCATEGORIZED) return !p.category;
    return p.category === filter;
  }), [photos, filter]);

  const openAt = (photo) => {
    const index = Math.max(0, shown.findIndex((p) => p.id === photo.id));
    onPlay(shown, index);
  };

  return (
    <>
      <Header now={now} title={t('photos')} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-3">
        {shown.length > 0 && (
          <button
            type="button"
            onClick={() => onPlay(shown, 0)}
            className="touch-btn h-12 rounded-2xl bg-family-gold text-family-ink font-black flex items-center justify-center gap-2 active:scale-95"
          >
            <Play className="w-5 h-5 fill-current" />{t('slideshow')}
          </button>
        )}
        {(categories.length > 0 || hasUncategorized) && (
          <div ref={chipsRef} className="flex gap-1.5 overflow-x-auto touch-pan-x -mx-3 px-3">
            <Chip active={filter === null} onClick={() => setFilter(null)}>{t('allVideos')}</Chip>
            {categories.map((c) => <Chip key={c} active={filter === c} onClick={() => setFilter(c)}>{c}</Chip>)}
            {hasUncategorized && categories.length > 0 && (
              <Chip active={filter === UNCATEGORIZED} onClick={() => setFilter(UNCATEGORIZED)}>{t('uncategorized')}</Chip>
            )}
          </div>
        )}

        {loaded && photos.length === 0 && (
          <div className="card p-6 flex flex-col items-center gap-2 text-center">
            <Images className="w-12 h-12 text-family-gold" />
            <p className="font-black text-lg">{t('noPhotos')}</p>
            {IS_KIOSK && (
              <>
                <p className="text-sm text-white/65">{t('uploadPhotosFromPhone')}</p>
                <p className="flex items-center gap-2 text-lg font-black text-family-gold" dir="ltr"><Globe className="w-5 h-5" />{publicUrl}</p>
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {shown.map((p) => (
            <div key={p.id} className="relative rounded-2xl overflow-hidden bg-black/40 ring-1 ring-white/10 shadow-lg">
              <button
                type="button"
                onClick={() => (IS_KIOSK ? openAt(p) : setSheet(p))}
                className="block w-full text-start active:scale-[0.98] transition"
              >
                <div className="relative aspect-square bg-black">
                  <img src={p.url} alt="" className="w-full h-full object-cover" />
                </div>
                <div className="px-2.5 py-1.5">
                  <p className="font-bold text-sm truncate" dir="auto">{p.title}</p>
                  <p className="text-[11px] text-white/50 truncate">{p.category || t('uncategorized')}</p>
                </div>
              </button>
              {IS_KIOSK && (
                <button
                  type="button"
                  onClick={() => setSheet(p)}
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
        <PhotoSheet
          photo={sheet}
          categories={categories}
          shown={shown}
          onClose={() => setSheet(null)}
          onChanged={() => { setSheet(null); load(); }}
          onPlayHere={openAt}
        />
      )}
    </>
  );
}
