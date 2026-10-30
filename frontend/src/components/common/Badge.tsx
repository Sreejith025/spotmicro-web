import React from 'react';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'cyan' | 'teal' | 'green' | 'amber' | 'rust' | 'red' | 'crimson' | 'purple' | 'plum' | 'slate';
  pulse?: boolean;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'cyan',
  pulse = false,
  className = '',
}) => {
  const variantStyles: Record<string, string> = {
    cyan: 'bg-fiery-teal-50 text-fiery-teal-700 border-fiery-teal-200',
    teal: 'bg-fiery-teal-50 text-fiery-teal-700 border-fiery-teal-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-fiery-amber-50 text-fiery-rust-700 border-fiery-amber-300',
    rust: 'bg-fiery-rust-50 text-fiery-rust-700 border-fiery-rust-200',
    red: 'bg-fiery-crimson-50 text-fiery-crimson-700 border-fiery-crimson-200',
    crimson: 'bg-fiery-crimson-50 text-fiery-crimson-700 border-fiery-crimson-200',
    purple: 'bg-fiery-plum-50 text-fiery-plum-700 border-fiery-plum-200',
    plum: 'bg-fiery-plum-50 text-fiery-plum-700 border-fiery-plum-200',
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium border tracking-wide uppercase ${variantStyles[variant]} ${className}`}
    >
      {pulse && (
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 bg-current" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-current" />
        </span>
      )}
      {children}
    </span>
  );
};
