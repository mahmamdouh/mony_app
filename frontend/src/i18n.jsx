import { createContext, useContext, useEffect, useMemo } from 'react';

const STRINGS = {
  ar: {
    appName: 'عائلة المهتدي',
    appTagline: 'بيتنا… ذكرٌ وعلمٌ وفرح',
    nextPrayer: 'الصلاة القادمة',
    remaining: 'متبقٍ',
    iqama: 'الإقامة',
    iqamaShort: 'إقامة',
    jumua: 'صلاة الجمعة',
    tomorrow: 'غداً',
    prayerTimes: 'مواقيت الصلاة',
    source: 'المصدر',
    weather: 'الطقس',
    feelsLike: 'الإحساس',
    humidity: 'الرطوبة',
    wind: 'الرياح',
    rainChance: 'احتمال المطر',
    sunrise: 'الشروق',
    sunset: 'الغروب',
    nextHours: 'الساعات القادمة',
    nextDays: 'الأيام القادمة',
    updatedAt: 'آخر تحديث',
    today: 'اليوم',
    kmh: 'كم/س',
    listen: 'استمع',
    listenTitle: 'الإذاعة والأناشيد',
    home: 'الرئيسية',
    quranShort: 'القرآن',
    radio: 'الإذاعة',
    music: 'الأناشيد والموسيقى',
    noSongs: 'لا توجد ملفات صوتية بعد',
    quran: 'القرآن الكريم',
    quranHint: 'تلاوات مباشرة بأصوات كبار القرّاء',
    apps: 'التطبيقات',
    appsHint: 'ألعاب وتعليم للأطفال',
    settings: 'الإعدادات',
    play: 'تشغيل',
    stop: 'إيقاف',
    nextSurah: 'السورة التالية',
    prevSurah: 'السورة السابقة',
    reciter: 'القارئ',
    surah: 'السورة',
    searchReciter: 'ابحث عن قارئ…',
    loading: 'جارٍ التحميل…',
    quranLoadError: 'تعذّر تحميل قائمة القرآن. تأكّد من اتصال الإنترنت.',
    quranPlayError: 'تعذّر تشغيل التلاوة.',
    playsOnSpeaker: 'يعمل الصوت دائماً على سمّاعة الجهاز، حتى عند التحكم من الهاتف.',
    nothingPlaying: 'لا يوجد تشغيل الآن',
    nowPlaying: 'يُشغَّل الآن',
    volume: 'مستوى الصوت',
    mute: 'كتم',
    unmute: 'إلغاء الكتم',
    back: 'رجوع',
    language: 'اللغة',
    arabic: 'العربية',
    english: 'English',
    mosque: 'المسجد',
    mosqueHint: 'تُجلب مواقيت الصلاة والإقامة من مواقيت (Mawaqit)',
    syncNow: 'تحديث المواقيت الآن',
    syncing: 'جارٍ التحديث…',
    synced: 'تم تحديث المواقيت',
    syncFailed: 'تعذّر التحديث، تحقّق من الإنترنت',
    speaker: 'السمّاعة',
    testSpeaker: 'اختبار السمّاعة',
    testing: 'جارٍ الاختبار…',
    speakerHint: 'سمّاعة USB موصولة بالجهاز',
    phoneControl: 'التحكم من الهاتف',
    phoneControlHint: 'افتح هذا العنوان من متصفح الهاتف على نفس الشبكة:',
    openingApp: 'جارٍ فتح التطبيق على الشاشة…',
    nativeOnly: 'هذا التطبيق يعمل على شاشة الجهاز فقط.',
    appNotInstalled: 'هذا التطبيق غير مثبّت على الجهاز بعد.',
    appLaunchError: 'تعذّر تشغيل التطبيق.',
    webApp: 'تطبيق ويب',
    nativeApp: 'على الجهاز',
    azan: 'الأذان',
  },
  en: {
    appName: 'Elmohtady Family',
    appTagline: 'Our home: remembrance, learning and joy',
    nextPrayer: 'Next prayer',
    remaining: 'in',
    iqama: 'Iqama',
    iqamaShort: 'Iqama',
    jumua: "Jumu'ah",
    tomorrow: 'Tomorrow',
    prayerTimes: 'Prayer times',
    source: 'Source',
    weather: 'Weather',
    feelsLike: 'Feels like',
    humidity: 'Humidity',
    wind: 'Wind',
    rainChance: 'Chance of rain',
    sunrise: 'Sunrise',
    sunset: 'Sunset',
    nextHours: 'Next hours',
    nextDays: 'Coming days',
    updatedAt: 'Updated',
    today: 'Today',
    kmh: 'km/h',
    listen: 'Listen',
    listenTitle: 'Radio & music',
    home: 'Home',
    quranShort: 'Quran',
    radio: 'Radio',
    music: 'Nasheeds & music',
    noSongs: 'No audio files yet',
    quran: 'Holy Quran',
    quranHint: 'Live recitations by renowned reciters',
    apps: 'Apps',
    appsHint: 'Games and learning for the kids',
    settings: 'Settings',
    play: 'Play',
    stop: 'Stop',
    nextSurah: 'Next surah',
    prevSurah: 'Previous surah',
    reciter: 'Reciter',
    surah: 'Surah',
    searchReciter: 'Search reciters…',
    loading: 'Loading…',
    quranLoadError: "Couldn't load the Quran list. Check the internet connection.",
    quranPlayError: "Couldn't start the recitation.",
    playsOnSpeaker: 'Audio always plays on the device speaker, even when controlled from a phone.',
    nothingPlaying: 'Nothing playing',
    nowPlaying: 'Now playing',
    volume: 'Volume',
    mute: 'Mute',
    unmute: 'Unmute',
    back: 'Back',
    language: 'Language',
    arabic: 'العربية',
    english: 'English',
    mosque: 'Mosque',
    mosqueHint: 'Prayer and iqama times come from Mawaqit',
    syncNow: 'Refresh prayer times',
    syncing: 'Refreshing…',
    synced: 'Prayer times updated',
    syncFailed: "Couldn't refresh. Check the internet connection.",
    speaker: 'Speaker',
    testSpeaker: 'Test speaker',
    testing: 'Testing…',
    speakerHint: 'USB speaker connected to the device',
    phoneControl: 'Phone control',
    phoneControlHint: 'Open this address in a phone browser on the same network:',
    openingApp: 'Opening the app on the screen…',
    nativeOnly: 'This app runs on the device screen only.',
    appNotInstalled: "This app isn't installed on the device yet.",
    appLaunchError: "Couldn't start the app.",
    webApp: 'Web app',
    nativeApp: 'On device',
    azan: 'Adhan',
  },
};

const PRAYER_NAMES = {
  ar: { Fajr: 'الفجر', Shuruq: 'الشروق', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء', Jumua: 'الجمعة' },
  en: { Fajr: 'Fajr', Shuruq: 'Sunrise', Dhuhr: 'Dhuhr', Asr: 'Asr', Maghrib: 'Maghrib', Isha: 'Isha', Jumua: "Jumu'ah" },
};

const WEATHER_TEXT = {
  ar: {
    clear: 'صافٍ', mostlyClear: 'صافٍ غالباً', partly: 'غائم جزئياً', overcast: 'غائم',
    fog: 'ضباب', drizzle: 'رذاذ', freezingDrizzle: 'رذاذ متجمّد', rain: 'مطر', heavyRain: 'مطر غزير',
    freezingRain: 'مطر متجمّد', snow: 'ثلج', heavySnow: 'ثلج كثيف', showers: 'زخّات مطر',
    snowShowers: 'زخّات ثلج', thunder: 'عاصفة رعدية', hail: 'عاصفة رعدية مع بَرَد',
  },
  en: {
    clear: 'Clear', mostlyClear: 'Mostly clear', partly: 'Partly cloudy', overcast: 'Overcast',
    fog: 'Fog', drizzle: 'Drizzle', freezingDrizzle: 'Freezing drizzle', rain: 'Rain', heavyRain: 'Heavy rain',
    freezingRain: 'Freezing rain', snow: 'Snow', heavySnow: 'Heavy snow', showers: 'Rain showers',
    snowShowers: 'Snow showers', thunder: 'Thunderstorm', hail: 'Thunderstorm with hail',
  },
};

const WMO_KEY = {
  0: 'clear', 1: 'mostlyClear', 2: 'partly', 3: 'overcast', 45: 'fog', 48: 'fog',
  51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'freezingDrizzle', 57: 'freezingDrizzle',
  61: 'rain', 63: 'rain', 65: 'heavyRain', 66: 'freezingRain', 67: 'freezingRain',
  71: 'snow', 73: 'snow', 75: 'heavySnow', 77: 'snow', 80: 'showers', 81: 'showers', 82: 'heavyRain',
  85: 'snowShowers', 86: 'snowShowers', 95: 'thunder', 96: 'hail', 99: 'hail',
};

const LOCALES = {
  ar: { base: 'ar-EG-u-nu-latn', hijri: 'ar-SA-u-ca-islamic-umalqura-nu-latn' },
  en: { base: 'en-GB', hijri: 'en-GB-u-ca-islamic-umalqura' },
};

const I18nContext = createContext(null);

export function I18nProvider({ lang, setLang, children }) {
  const value = useMemo(() => {
    const strings = STRINGS[lang] || STRINGS.ar;
    const loc = LOCALES[lang] || LOCALES.ar;
    const fmt = (opts, locale = loc.base) => (date) => new Intl.DateTimeFormat(locale, opts).format(date);
    return {
      lang,
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      setLang,
      t: (key) => strings[key] ?? STRINGS.en[key] ?? key,
      prayer: (id) => (PRAYER_NAMES[lang] || PRAYER_NAMES.ar)[id] || id,
      weatherText: (code) => (WEATHER_TEXT[lang] || WEATHER_TEXT.ar)[WMO_KEY[code] || 'overcast'],
      gregorian: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      hijri: fmt({ day: 'numeric', month: 'long', year: 'numeric' }, loc.hijri),
      weekdayShort: fmt({ weekday: 'short' }),
    };
  }, [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = value.dir;
  }, [lang, value.dir]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n() {
  return useContext(I18nContext);
}
