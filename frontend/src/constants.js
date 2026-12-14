export const RADIO_STATIONS = [
  {
    id: 'quran-cairo',
    nameAr: 'إذاعة القرآن الكريم',
    nameEn: 'Holy Quran Radio',
    placeAr: 'القاهرة',
    placeEn: 'Cairo',
    url: 'https://n03.radiojar.com/8s5u5tpdtwzuv',
  },
  {
    id: 'quran-cairo-2',
    nameAr: 'القرآن الكريم – بث ٢',
    nameEn: 'Holy Quran Radio 2',
    placeAr: 'القاهرة',
    placeEn: 'Cairo',
    url: 'http://n0a.radiojar.com/8s5u5tpdtwzuv',
  },
  {
    id: '9090',
    nameAr: 'راديو 9090',
    nameEn: '9090 FM',
    placeAr: 'القاهرة',
    placeEn: 'Cairo',
    url: 'https://9090streaming.mobtada.com/9090FMEGYPT',
  },
  {
    id: 'bbc-arabic',
    nameAr: 'بي بي سي عربي',
    nameEn: 'BBC Arabic',
    placeAr: 'لندن',
    placeEn: 'London',
    url: 'http://stream.live.vc.bbcmedia.co.uk/bbc_arabic_radio',
  },
];

export const LANG_KEY = 'elmohtady_lang';

/** The Pi touchscreen loads the hub from localhost; phones use the LAN address. */
const query = new URLSearchParams(window.location.search);
export const IS_KIOSK = query.has('kiosk')
  || (!query.has('phone') && ['localhost', '127.0.0.1'].includes(window.location.hostname));

export const KIDS_APPS = [
  { id: 'gcompris', nameEn: 'GCompris', nameAr: 'جي كومبريس', kind: 'native', port: null, color: '#FF6B35' },
  { id: 'sugarizer', nameEn: 'Sugarizer', nameAr: 'سوجارايزر', kind: 'web', port: 8103, color: '#2EC4B6' },
  { id: 'feedthemonster', nameEn: 'Feed the Monster', nameAr: 'أطعم الوحش', kind: 'web', port: 8105, color: '#7B2D8B' },
  { id: 'tuxpaint', nameEn: 'Tux Paint', nameAr: 'تكس بينت', kind: 'native', port: null, color: '#06D6A0' },
  { id: 'kiwix', nameEn: 'Kiwix', nameAr: 'كيويكس', kind: 'web', port: 8109, color: '#3A86FF' },
  { id: 'scratch3', nameEn: 'Scratch 3', nameAr: 'سكراتش 3', kind: 'web', port: 8110, color: '#FF6B6B' },
  { id: 'phet', nameEn: 'PhET Simulations', nameAr: 'فيت للمحاكاة', kind: 'web', port: 8111, color: '#4ECDC4' },
  { id: 'tuxmath', nameEn: 'TuxMath', nameAr: 'تكس ماث', kind: 'native', port: null, color: '#45B7D1' },
  { id: 'tuxtyping', nameEn: 'Tux Typing', nameAr: 'تكس تايبنج', kind: 'native', port: null, color: '#96CEB4' },
  { id: 'phoniebox', nameEn: 'Phoniebox', nameAr: 'فونيبوكس', kind: 'web', port: 8114, color: '#FFEAA7' },
];
