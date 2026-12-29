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

  if (resolvedPhoto) {
    return (
      <img
        src={resolvedPhoto}
        alt={resolvedName}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-teal-50 border border-teal-200/80 text-teal-800 font-bold inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {getMemberInitial(resolvedName)}
    </span>
  );
};
