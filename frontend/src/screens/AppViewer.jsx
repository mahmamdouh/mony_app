import { ArrowRight } from 'lucide-react';

export default function AppViewer({ app, onBack, message }) {
  const host = window.location.hostname || 'localhost';
  const src = app?.kind === 'web' && app.port ? `http://${host}:${app.port}` : null;

  return (
    <div className="h-full w-full bg-black flex flex-col">
      <header className="flex items-center gap-3 p-2 bg-family-ink">
        <button className="touch-btn glass rounded-full px-3" onClick={onBack}>
          <ArrowRight className="w-5 h-5" />
        </button>
        <h2 className="font-black">{app?.nameAr} · {app?.nameEn}</h2>
      </header>
      {src ? (
        <iframe title={app.id} src={src} className="flex-1 w-full border-0 bg-white" />
      ) : (
        <div className="flex-1 family-bg flex items-center justify-center p-6 text-center">
          <div className="glass rounded-2xl p-6 max-w-md">
            <p className="font-bold">{message || 'جاري فتح التطبيق على الجهاز…'}</p>
            <p className="text-sm opacity-80 mt-2">التطبيقات الأصلية تعمل على شاشة الراسبيري باي فقط.</p>
          </div>
        </div>
      )}
    </div>
  );
}
