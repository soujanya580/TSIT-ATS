import { useEffect, useState } from 'react';
import { TSIT_LOGO_FALLBACK_URL, TSIT_LOGO_LOCAL } from '../data/companies';
import { cn } from '../lib/utils';
import { CompanyInfo } from '../types/ats';

interface TsitWordmarkTileProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const TSIT_SIZE_MAP = {
  sm: 'h-8 px-2 rounded-lg',
  md: 'h-10 px-2.5 rounded-xl',
  lg: 'h-14 px-4 rounded-2xl',
};

export function TsitWordmarkTile({ size = 'md', className }: TsitWordmarkTileProps) {
  const [srcStage, setSrcStage] = useState<'local' | 'remote' | 'text'>('local');

  if (srcStage === 'text') {
    return (
      <div
        className={cn(
          'bg-white text-[#0b0f17] font-extrabold tracking-tight flex items-center justify-center shrink-0 border border-slate-200 shadow-xs select-none px-3',
          TSIT_SIZE_MAP[size],
          className
        )}
        aria-label="TSIT Digital"
        title="TSIT Digital"
      >
        <span className={size === 'sm' ? 'text-[11px]' : size === 'lg' ? 'text-sm' : 'text-xs'}>
          TSIT Digital
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'bg-[#111824] border border-white/15 flex items-center justify-center shrink-0 shadow-xs overflow-hidden',
        TSIT_SIZE_MAP[size],
        className
      )}
      aria-label="TSIT Digital"
      title="TSIT Digital"
    >
      <img
        src={srcStage === 'local' ? TSIT_LOGO_LOCAL : TSIT_LOGO_FALLBACK_URL}
        alt="TSIT Digital logo"
        onError={() => setSrcStage((prev) => (prev === 'local' ? 'remote' : 'text'))}
        className={cn(
          'object-contain block',
          size === 'sm' ? 'h-6 w-auto' : size === 'lg' ? 'h-10 w-auto' : 'h-7 w-auto'
        )}
      />
    </div>
  );
}

interface CompanyLogoProps {
  company: Pick<CompanyInfo, 'id' | 'name' | 'domain' | 'iconSlug' | 'brandColor' | 'logoAssetUrl'>;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const TILE_SIZE_MAP = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-xl',
};

const IMG_SIZE_MAP = {
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-8 h-8',
};

export function CompanyLogo({ company, size = 'md', className }: CompanyLogoProps) {
  const isTsit = company.id === 'tsit-digital' || company.name.toLowerCase().includes('tsit');

  const initialStage = company.logoAssetUrl ? 'asset' : 'simpleicons';
  const [stage, setStage] = useState<'asset' | 'simpleicons' | 'google' | 'monogram'>(initialStage);

  useEffect(() => {
    setStage(company.logoAssetUrl ? 'asset' : 'simpleicons');
  }, [company.id, company.logoAssetUrl]);

  if (isTsit) {
    return <TsitWordmarkTile size={size} className={className} />;
  }

  const initials = company.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (stage === 'monogram') {
    return (
      <div
        className={cn(
          'flex items-center justify-center shrink-0 font-extrabold text-white border border-white/15 shadow-xs select-none',
          TILE_SIZE_MAP[size],
          size === 'sm' ? 'text-[11px]' : size === 'lg' ? 'text-sm' : 'text-xs',
          className
        )}
        style={{ backgroundColor: company.brandColor || '#14b8a6' }}
        aria-label={`${company.name} logo`}
        title={company.name}
      >
        {initials}
      </div>
    );
  }

  const src =
    stage === 'asset' && company.logoAssetUrl
      ? company.logoAssetUrl
      : stage === 'simpleicons'
      ? `https://cdn.simpleicons.org/${encodeURIComponent(company.iconSlug || company.id)}`
      : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(company.domain)}&sz=128`;

  const advanceStage = () => {
    setStage((prev) => {
      if (prev === 'asset') return 'simpleicons';
      if (prev === 'simpleicons') return 'google';
      return 'monogram';
    });
  };

  const isFullBleedAsset = stage === 'asset' && company.id === 'clayworks';

  return (
    <div
      className={cn(
        'flex items-center justify-center shrink-0 shadow-xs overflow-hidden',
        isFullBleedAsset
          ? 'bg-[#9e5b24] border border-white/15'
          : 'bg-white border border-slate-200',
        TILE_SIZE_MAP[size],
        className
      )}
      aria-label={`${company.name} logo`}
      title={company.name}
    >
      <img
        src={src}
        alt={`${company.name} logo`}
        referrerPolicy="no-referrer"
        onError={advanceStage}
        className={cn(
          isFullBleedAsset ? 'w-full h-full object-cover' : cn('object-contain', IMG_SIZE_MAP[size])
        )}
      />
    </div>
  );
}
