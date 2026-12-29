import { AppSettings, BazaarCatalogItem, BazaarItemPickerMode } from '../types';

export const DEFAULT_BAZAAR_CATALOG: BazaarCatalogItem[] = [
  { id: 'rice', name: 'চাল', icon: '🍚' },
  { id: 'lentil', name: 'ডাল', icon: '🫘' },
  { id: 'sugar', name: 'চিনি', icon: '🍬' },
  { id: 'salt', name: 'লবণ', icon: '🧂' },
  { id: 'onion', name: 'পেঁয়াজ', icon: '🧅' },
  { id: 'garlic', name: 'রসুন', icon: '🧄' },
  { id: 'chili', name: 'মরিচ', icon: '🌶️' },
  { id: 'turmeric', name: 'হলুদ', icon: '🟡' },
  { id: 'oil', name: 'তেল', icon: '🫗' },
  { id: 'potato', name: 'আলু', icon: '🥔' },
  { id: 'egg', name: 'ডিম', icon: '🥚' },
  { id: 'fish', name: 'মাছ', icon: '🐟' },
  { id: 'chicken', name: 'মুরগি', icon: '🍗' },
  { id: 'meat', name: 'মাংস', icon: '🥩' },
  { id: 'veg', name: 'সবজি', icon: '🥬' },
  { id: 'ginger', name: 'আদা', icon: '🫚' },
  { id: 'coriander', name: 'ধনেপাতা', icon: '🌿' },
  { id: 'milk', name: 'দুধ', icon: '🥛' },
  { id: 'tea', name: 'চা পাতা', icon: '🍵' },
  { id: 'lemon', name: 'লেবু', icon: '🍋' },
];

export const PRESET_BAZAAR_ICONS: string[] = [
  '🍚',
  '🫘',
  '🍬',
  '🧂',
  '🧅',
  '🧄',
  '🌶️',
  '🟡',
  '🫗',
  '🥔',
  '🥚',
  '🐟',
  '🍗',
  '🥩',
  '🥬',
  '🥦',
  '🍅',
  '🥒',
  '🥕',
  '🍆',
  '🫚',
  '🌿',
  '🍋',
  '🥛',
  '🍵',
  '☕',
  '🍞',
  '🍜',
  '🫙',
  '🧼',
  '🛍️',
];

export function sanitizeBazaarCatalog(raw: unknown): BazaarCatalogItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BazaarCatalogItem[] = [];
  for (let i = 0; i < raw.length && out.length < 60; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = String(obj.name ?? '').trim().slice(0, 40);
    if (!name) continue;
    const rawId = String(obj.id ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    const id = rawId && !seen.has(rawId) ? rawId : `item_${i + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const icon = String(obj.icon ?? '').trim().slice(0, 12) || '🛍️';
    out.push({ id, name, icon });
  }
  return out;
}

export function getEffectiveBazaarCatalog(
  settings?: Pick<AppSettings, 'bazaarItemCatalog'>
): BazaarCatalogItem[] {
  const cleaned = sanitizeBazaarCatalog(settings?.bazaarItemCatalog);
  return cleaned.length > 0 ? cleaned : DEFAULT_BAZAAR_CATALOG;
}

export function getEffectiveBazaarPickerMode(
  settings?: Pick<AppSettings, 'bazaarItemPickerMode'>
): BazaarItemPickerMode {
  if (
    settings?.bazaarItemPickerMode === 'icon' ||
    settings?.bazaarItemPickerMode === 'name' ||
    settings?.bazaarItemPickerMode === 'both'
  ) {
    return settings.bazaarItemPickerMode;
  }
  return 'both';
}

export function splitDescriptionTokens(description: string): string[] {
  return description
    .split(/[,،]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Merges selected catalog items back into the bazaar description while preserving
 * any custom free-text tokens the user typed manually.
 */
export function mergeCatalogSelectionIntoDescription(
  currentDescription: string,
  catalogItems: BazaarCatalogItem[],
  selectedIds: string[]
): string {
  const catalogNames = new Set(catalogItems.map((it) => it.name.trim()));
  const existingCustomTokens = splitDescriptionTokens(currentDescription).filter(
    (tok) => !catalogNames.has(tok)
  );
  const selectedNames = catalogItems
    .filter((it) => selectedIds.includes(it.id))
    .map((it) => it.name.trim());
  const merged = [...existingCustomTokens, ...selectedNames];
  return merged.join(', ');
}
