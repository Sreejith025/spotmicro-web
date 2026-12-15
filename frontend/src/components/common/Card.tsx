import React from 'react';

interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  glow?: boolean;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  action,
  children,
  className = '',
  glow = false,
}) => {
  return (
    <div
      className={`relative bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-sm rounded-xl p-5 overflow-hidden transition-all duration-200 hover:border-fiery-teal/40 hover:shadow-md ${
        glow ? 'shadow-[0_4px_20px_rgba(15,76,92,0.12)] border-fiery-teal/50' : ''
      } ${className}`}
    >
      {/* Corner fiery palette decoration line */}
      <div className="absolute top-0 right-0 w-8 h-8 pointer-events-none overflow-hidden">
        <div className="absolute top-0 right-0 w-12 h-[2px] bg-gradient-to-l from-fiery-rust/60 via-fiery-amber/40 to-transparent transform rotate-45 translate-x-3 -translate-y-1"></div>
      </div>

      {(title || action) && (
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-4 mb-4 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            {title && (
              <h3 className="text-sm font-semibold text-slate-800 tracking-wider uppercase font-mono flex items-center gap-2">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
          {action && <div className="flex-shrink-0 flex flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}

      <div>{children}</div>
    </div>
  );
};
