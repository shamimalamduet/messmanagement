import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { BazaarCatalogItem, BazaarItemPickerMode } from '../types';
import {
  mergeCatalogSelectionIntoDescription,
  splitDescriptionTokens,
} from '../utils/bazaarCatalog';
import { toBnDigits } from '../utils/dateAndFormat';

interface BazaarItemPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentDescription: string;
  items: BazaarCatalogItem[];
  displayMode: BazaarItemPickerMode;
  onApply: (nextDescription: string) => void;
}

export const BazaarItemPickerModal: React.FC<BazaarItemPickerModalProps> = ({
  isOpen,
  onClose,
  currentDescription,
  items,
  displayMode,
  onApply,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    const tokens = new Set(splitDescriptionTokens(currentDescription));
    const matched = items.filter((item) => tokens.has(item.name.trim())).map((item) => item.id);
    setSelectedIds(matched);
    setSearchQuery('');
  }, [isOpen, currentDescription, items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) => item.name.toLowerCase().includes(q) || item.icon.includes(q)
    );
  }, [items, searchQuery]);

  const selectedNames = useMemo(
    () => items.filter((item) => selectedIds.includes(item.id)).map((item) => item.name),
    [items, selectedIds]
  );

  if (!isOpen) return null;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirm = () => {
    onApply(mergeCatalogSelectionIntoDescription(currentDescription, items, selectedIds));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="নিত্য পণ্য নির্বাচন"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              নিত্য পণ্যের তালিকা
            </h3>
            <p className="text-[11px] text-slate-500">
              {selectedIds.length > 0
                ? `${toBnDigits(selectedIds.length)}টি পণ্য নির্বাচিত হয়েছে`
                : 'যে পণ্যগুলো কেনা হয়েছে তা ট্যাপ করে সিলেক্ট করুন'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        {items.length > 8 && (
          <div className="px-4 pt-3 pb-1">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="পণ্য খুঁজুন (যেমন: চাল, তেল, পেঁয়াজ)..."
                className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600 focus:bg-white"
              />
            </div>
          </div>
        )}

        {/* Item Grid */}
        <div className="p-4 overflow-y-auto flex-1">
          {filteredItems.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              কোনো পণ্য পাওয়া যায়নি।
            </p>
          ) : displayMode === 'icon' ? (
            <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
              {filteredItems.map((item) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    title={item.name}
                    aria-label={item.name}
                    aria-pressed={selected}
                    className={`relative aspect-square rounded-xl border flex items-center justify-center text-2xl transition active:scale-95 cursor-pointer ${
                      selected
                        ? 'bg-teal-50 border-teal-600 ring-2 ring-teal-500/30'
                        : 'bg-white border-slate-200 hover:border-teal-400 hover:bg-slate-50'
                    }`}
                  >
                    <span aria-hidden="true">{item.icon}</span>
                    {selected && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-teal-700 text-white flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : displayMode === 'name' ? (
            <div className="flex flex-wrap gap-2">
              {filteredItems.map((item) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    aria-pressed={selected}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition active:scale-[0.98] cursor-pointer ${
                      selected
                        ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-teal-400 hover:bg-teal-50/40'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {filteredItems.map((item) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    aria-pressed={selected}
                    className={`relative min-h-[68px] p-2 rounded-xl border flex flex-col items-center justify-center gap-1 text-center transition active:scale-95 cursor-pointer ${
                      selected
                        ? 'bg-teal-50 border-teal-600 text-teal-950 ring-1 ring-teal-600'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-teal-400 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-xl leading-none" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="text-xs font-semibold leading-tight line-clamp-1">
                      {item.name}
                    </span>
                    {selected && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-teal-700 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 space-y-2.5">
          {selectedNames.length > 0 && (
            <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 leading-snug">
              <span className="font-semibold text-teal-800">নির্বাচিত:</span>{' '}
              {selectedNames.join(', ')}
            </div>
          )}
          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
              >
                সব বাদ
              </button>
            )}
            <button
              type="button"
              onClick={handleConfirm}
              className="flex-1 min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              বিবরণে যোগ করুন
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
