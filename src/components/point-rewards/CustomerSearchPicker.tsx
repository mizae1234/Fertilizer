'use client';

import { useState, useEffect } from 'react';
import type { CustomerSearchItem } from './types';

interface CustomerSearchPickerProps {
    label: string;
    selected: CustomerSearchItem | null;
    onSelect: (customer: CustomerSearchItem | null) => void;
    accentColor?: 'emerald' | 'indigo';
}

export default function CustomerSearchPicker({
    label,
    selected,
    onSelect,
    accentColor = 'emerald',
}: CustomerSearchPickerProps) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<CustomerSearchItem[]>([]);

    useEffect(() => {
        const q = query.trim();
        if (!q || selected) {
            setResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const res = await fetch(`/api/customers?search=${encodeURIComponent(q)}`);
                if (res.ok) {
                    const list = await res.json();
                    setResults(Array.isArray(list) ? list.slice(0, 15) : []);
                }
            } catch {
                setResults([]);
            }
        }, 200);
        return () => clearTimeout(timer);
    }, [query, selected]);

    const isIndigo = accentColor === 'indigo';

    return (
        <div className="relative">
            <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                {label} <span className="text-rose-500">*</span>
            </label>
            {selected ? (
                <div
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border ${
                        isIndigo
                            ? 'border-indigo-200 bg-indigo-50/70'
                            : 'border-emerald-200 bg-emerald-50/70'
                    }`}
                >
                    <div>
                        <p className="text-sm font-bold text-gray-800">
                            {selected.name}{' '}
                            <span className="text-xs font-normal text-gray-500">({selected.phone})</span>
                        </p>
                        <p
                            className={`text-xs font-semibold ${
                                isIndigo ? 'text-indigo-700' : 'text-emerald-700'
                            }`}
                        >
                            แต้มคงเหลือ: {selected.totalPoints.toLocaleString()} แต้ม
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            onSelect(null);
                            setQuery('');
                        }}
                        className="text-gray-400 hover:text-rose-500 px-2 text-sm"
                    >
                        ✕
                    </button>
                </div>
            ) : (
                <>
                    <input
                        type="text"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="🔍 พิมพ์ชื่อหรือเบอร์โทรลูกค้า..."
                        className={`w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:ring-2 ${
                            isIndigo ? 'focus:ring-indigo-500' : 'focus:ring-emerald-500'
                        }`}
                    />
                    {results.length > 0 && (
                        <div className="absolute z-40 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-56 overflow-y-auto">
                            {results.map(c => (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => {
                                        onSelect(c);
                                        setResults([]);
                                    }}
                                    className={`w-full text-left px-3.5 py-2.5 border-b border-gray-50 last:border-0 flex items-center justify-between ${
                                        isIndigo ? 'hover:bg-indigo-50' : 'hover:bg-emerald-50'
                                    }`}
                                >
                                    <div>
                                        <span className="text-sm font-medium text-gray-800">{c.name}</span>
                                        <span className="text-xs text-gray-400 ml-2">{c.phone}</span>
                                    </div>
                                    <span
                                        className={`text-xs font-bold ${
                                            isIndigo ? 'text-indigo-600' : 'text-emerald-600'
                                        }`}
                                    >
                                        {c.totalPoints.toLocaleString()} แต้ม
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
