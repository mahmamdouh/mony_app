import { ArrowRight } from 'lucide-react';

export default function Applications({ apps, onBack, onOpen }) {
  return (
    <div className="family-bg h-full w-full overflow-y-auto p-3 sm:p-4">
      <div className="max-w-5xl mx-auto">
        <header className="flex items-center gap-3 mb-3">
          <button className="touch-btn glass rounded-full px-3" onClick={onBack}>
            <ArrowRight className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-black">التطبيقات التعليمية</h2>
        </header>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {(apps || []).map((app) => (
            <button
              key={app.id}
              className="touch-btn glass rounded-2xl p-4 text-center min-h-[110px]"
              style={{ borderColor: app.color }}
              onClick={() => onOpen(app)}
            >
              <div className="w-10 h-10 rounded-full mx-auto mb-2" style={{ background: app.color }} />
              <p className="font-black">{app.nameAr}</p>
              <p className="text-xs opacity-70">{app.nameEn}</p>
              <p className="text-[10px] mt-1 opacity-60">{app.kind === 'web' ? 'Web' : 'Native'}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
