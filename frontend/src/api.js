import axios from 'axios';

const api = axios.create({ timeout: 20000 });

export const getNow = () => api.get('/api/now').then((r) => r.data);
export const getSongs = () => api.get('/api/songs').then((r) => r.data);
export const getVolume = () => api.get('/api/volume').then((r) => r.data);
export const setVolume = (level) => api.post('/api/volume', { level });
export const playRadio = (url, action) => api.post('/api/radio', { url, action });
export const playSong = (filename, action) => api.post('/api/songs/play', { filename, action });
export const stopAudio = () => api.post('/api/stop');
export const getApps = () => api.get('/api/apps').then((r) => r.data);
export const launchApp = (id) => api.post(`/api/launch/${id}`);
export const getReciters = () => api.get('/api/quran/reciters').then((r) => r.data);
export const getSurahs = () => api.get('/api/quran/surahs').then((r) => r.data);
export const playQuran = (payload) => api.post('/api/quran/play', payload);
export const getMawaqitSettings = () => api.get('/api/mawaqit/settings').then((r) => r.data);
export const saveMawaqitSettings = (body) => api.post('/api/mawaqit/settings', body);
export const syncPrayers = () => api.post('/api/prayers/sync').then((r) => r.data);
export const scanMosques = () => api.get('/api/mawaqit/scan').then((r) => r.data);

export default api;
