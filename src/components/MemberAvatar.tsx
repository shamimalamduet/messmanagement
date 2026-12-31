import React from 'react';
import { Member } from '../types';
import { getMemberInitial } from '../utils/memberAvatar';

interface MemberAvatarProps {
  member?: Pick<Member, 'name' | 'photoUrl'> | null;
  name?: string;
  photoUrl?: string;
  show?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MemberAvatarProps['size']>, string> = {
  xs: 'w-5 h-5 text-[10px]',
  sm: 'w-6 h-6 text-[11px]',
  md: 'w-7 h-7 text-xs',
  lg: 'w-10 h-10 text-sm',
};

const SIZE_PX: Record<NonNullable<MemberAvatarProps['size']>, { box: number; font: number }> = {
  xs: { box: 20, font: 10 },
  sm: { box: 24, font: 11 },
  md: { box: 28, font: 12 },
  lg: { box: 40, font: 14 },
};

export const MemberAvatar: React.FC<MemberAvatarProps> = ({
  member,
  name,
  photoUrl,
  show = true,
  size = 'sm',
  className = '',
}) => {
  if (!show) return null;
  const resolvedName = member?.name ?? name ?? '';
  const resolvedPhoto = member?.photoUrl ?? photoUrl ?? '';
  const sizeClass = SIZE_CLASSES[size];
  const { box, font } = SIZE_PX[size];

  if (resolvedPhoto) {
    return (
      <img
        src={resolvedPhoto}
        alt={resolvedName}
        width={box}
        height={box}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0 ${className}`}
        style={{
          width: `${box}px`,
          height: `${box}px`,
          minWidth: `${box}px`,
          minHeight: `${box}px`,
          maxWidth: `${box}px`,
          maxHeight: `${box}px`,
          borderRadius: '9999px',
          objectFit: 'cover',
          objectPosition: 'center top',
          display: 'inline-block',
          flexShrink: 0,
          border: '1px solid #e2e8f0',
          backgroundColor: '#f1f5f9',
        }}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-teal-50 border border-teal-200/80 text-teal-800 font-bold inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{
        width: `${box}px`,
        height: `${box}px`,
        minWidth: `${box}px`,
        minHeight: `${box}px`,
        maxWidth: `${box}px`,
        maxHeight: `${box}px`,
        borderRadius: '9999px',
        backgroundColor: '#f0fdfa',
        border: '1px solid #99f6e4',
        color: '#115e59',
        fontWeight: 700,
        fontSize: `${font}px`,
        lineHeight: 1,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {getMemberInitial(resolvedName)}
    </span>
  );
};
