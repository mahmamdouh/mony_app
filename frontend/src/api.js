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
export const setQuranRepeat = (repeat) => api.post('/api/quran/repeat', { repeat }).then((r) => r.data);
export const saveHubSettings = (body) => api.post('/api/hub/settings', body).then((r) => r.data);
export const selectMosque = (id) => api.post('/api/mosques/select', { id }).then((r) => r.data);
export const syncPrayers = () => api.post('/api/prayers/sync').then((r) => r.data);

// System (host agent)
const slow = { timeout: 130000 };
export const getWifi = () => api.get('/api/system/wifi').then((r) => r.data);
export const scanWifi = () => api.get('/api/system/wifi/scan', slow).then((r) => r.data);
export const connectWifi = (ssid, password) => api.post('/api/system/wifi/connect', { ssid, password }, slow).then((r) => r.data);
export const forgetWifi = (ssid) => api.post('/api/system/wifi/forget', { ssid }).then((r) => r.data);
export const getBluetooth = () => api.get('/api/system/bluetooth', slow).then((r) => r.data);
export const scanBluetooth = () => api.post('/api/system/bluetooth/scan', null, slow).then((r) => r.data);
export const bluetoothAction = (action, mac) => api.post(`/api/system/bluetooth/${action}`, { mac }, slow).then((r) => r.data);
export const getDisplay = () => api.get('/api/system/display').then((r) => r.data);
export const setDisplay = (body) => api.post('/api/system/display', body).then((r) => r.data);

// Screen commands
export const showOnScreen = (body) => api.post('/api/screen/show', body).then((r) => r.data);

// Videos
export const getVideos = () => api.get('/api/videos').then((r) => r.data);
export const uploadVideo = (file, { title, category }, onProgress) => api.post('/api/videos/upload', file, {
  params: { filename: file.name, title, category },
  headers: { 'Content-Type': 'application/octet-stream' },
  timeout: 0,
  onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
}).then((r) => r.data);
export const updateVideo = (id, body) => api.patch(`/api/videos/${id}`, body).then((r) => r.data);
export const deleteVideo = (id) => api.delete(`/api/videos/${id}`).then((r) => r.data);
export const addVideoCategory = (name) => api.post('/api/videos/categories', { name }).then((r) => r.data);
export const deleteVideoCategory = (name) => api.delete(`/api/videos/categories/${encodeURIComponent(name)}`).then((r) => r.data);

export const getPhotos = () => api.get('/api/photos').then((r) => r.data);
export const uploadPhoto = (file, { title, category }, onProgress) => api.post('/api/photos/upload', file, {
  params: { filename: file.name, title, category },
  headers: { 'Content-Type': 'application/octet-stream' },
  timeout: 0,
  onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
}).then((r) => r.data);
export const updatePhoto = (id, body) => api.patch(`/api/photos/${id}`, body).then((r) => r.data);
export const deletePhoto = (id) => api.delete(`/api/photos/${id}`).then((r) => r.data);

// Calendar
export const getEvents = (start, end) => api.get('/api/events', { params: { start, end } }).then((r) => r.data);
export const addEvent = (body) => api.post('/api/events', body).then((r) => r.data);
export const updateEvent = (id, body) => api.put(`/api/events/${id}`, body).then((r) => r.data);
export const deleteEvent = (id) => api.delete(`/api/events/${id}`).then((r) => r.data);

export const errorText = (err, fallback) => err?.response?.data?.detail || fallback;

export default api;
