import axios from 'axios';

const api = axios.create({ timeout: 20000 });

export const getNow = () => api.get('/api/now').then((r) => r.data);
export const getAudioStatus = () => api.get('/api/audio/status').then((r) => r.data);
export const getSongs = () => api.get('/api/songs').then((r) => r.data);
export const setVolume = (level) => api.post('/api/volume', { level });
export const playRadio = (url, action, name) => api.post('/api/radio', { url, action, name });
export const playSong = (filename, action) => api.post('/api/songs/play', { filename, action });
export const stopAudio = () => api.post('/api/stop');
export const testSpeaker = () => api.get('/api/test_speaker').then((r) => r.data);
export const getApps = () => api.get('/api/apps').then((r) => r.data);
export const launchApp = (id) => api.post(`/api/launch/${id}`);
export const getReciters = (lang = 'ar') => api.get('/api/quran/reciters', { params: { lang } }).then((r) => r.data);
export const getSurahs = (lang = 'ar') => api.get('/api/quran/surahs', { params: { lang } }).then((r) => r.data);
export const playQuran = (payload) => api.post('/api/quran/play', payload);
export const saveHubSettings = (body) => api.post('/api/hub/settings', body).then((r) => r.data);
export const selectMosque = (id) => api.post('/api/mosques/select', { id }).then((r) => r.data);
export const syncPrayers = () => api.post('/api/prayers/sync').then((r) => r.data);

export default api;
