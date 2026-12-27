'use client';

import type { CategoryIconName } from '@lateron/shared';
import {
  BookOpen,
  Briefcase,
  Calendar,
  DollarSign,
  Heart,
  Home,
  Phone,
  ShoppingBag,
  Star,
  Tag,
  User,
  Zap,
} from 'lucide-react';

export function CategoryIcon({
  name,
  className = 'w-4 h-4',
  style,
}: {
  name: CategoryIconName;
  className?: string;
  style?: React.CSSProperties;
}) {
  switch (name) {
    case 'user':
      return <User className={className} style={style} />;
    case 'briefcase':
      return <Briefcase className={className} style={style} />;
    case 'book':
      return <BookOpen className={className} style={style} />;
    case 'shopping-bag':
      return <ShoppingBag className={className} style={style} />;
    case 'heart':
      return <Heart className={className} style={style} />;
    case 'star':
      return <Star className={className} style={style} />;
    case 'home':
      return <Home className={className} style={style} />;
    case 'phone':
      return <Phone className={className} style={style} />;
    case 'dollar':
      return <DollarSign className={className} style={style} />;
    case 'calendar':
      return <Calendar className={className} style={style} />;
    case 'zap':
      return <Zap className={className} style={style} />;
    case 'tag':
    default:
      return <Tag className={className} style={style} />;
  }
}

export const CATEGORY_ICON_OPTIONS: Array<{ name: CategoryIconName; label: string }> = [
  { name: 'user', label: 'Personal' },
  { name: 'briefcase', label: 'Work' },
  { name: 'book', label: 'Study' },
  { name: 'shopping-bag', label: 'Shopping' },
  { name: 'heart', label: 'Health' },
  { name: 'home', label: 'Home' },
  { name: 'phone', label: 'Calls' },
  { name: 'calendar', label: 'Events' },
  { name: 'dollar', label: 'Finance' },
  { name: 'star', label: 'Favorites' },
  { name: 'zap', label: 'Quick' },
  { name: 'tag', label: 'General' },
];
