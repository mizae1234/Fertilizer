'use client';

import { useEffect, useState } from 'react';

interface CreditDueDateFieldProps {
    value: string;
    onChange: (nextDate: string) => void;
    label?: string;
}

export function addDaysFromTodayLocal(days: number): string {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getDaysFromToday(dateStr: string): number | null {
    if (!dateStr) return null;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export default function CreditDueDateField({
    value,
    onChange,
    label = '📅 ครบกำหนด:',
}: CreditDueDateFieldProps) {
    const [daysInput, setDaysInput] = useState<string>(() => {
        const diff = getDaysFromToday(value);
        return diff !== null && diff >= 0 ? String(diff) : '';
    });

    // Keep numeric days box synced whenever `value` changes externally (e.g. user picks from calendar)
    useEffect(() => {
        if (!value) {
            setDaysInput('');
            return;
        }
        const diff = getDaysFromToday(value);
        if (diff === null || diff < 0) {
            setDaysInput('');
            return;
        }
        setDaysInput((prev) => {
            const parsedPrev = prev !== '' ? parseInt(prev, 10) : NaN;
            if (!isNaN(parsedPrev) && parsedPrev === diff) return prev;
            return String(diff);
        });
    }, [value]);

    const handleDaysChange = (raw: string) => {
        const cleaned = raw.replace(/[^\d]/g, '');
        if (!cleaned) {
            setDaysInput('');
            onChange('');
            return;
        }
        const clamped = Math.min(3650, parseInt(cleaned, 10));
        setDaysInput(String(clamped));
        onChange(addDaysFromTodayLocal(clamped));
    };

    const handleDatePickerChange = (nextDate: string) => {
        onChange(nextDate);
        const diff = getDaysFromToday(nextDate);
        setDaysInput(diff !== null && diff >= 0 ? String(diff) : '');
    };

    return (
        <div className="rounded-lg bg-amber-50/50 border border-amber-100 p-2">
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 shrink-0">
                    <label className="text-xs font-medium text-amber-800">⏱️ เครดิต:</label>
                    <input
                        type="text"
                        inputMode="numeric"
                        value={daysInput}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleDaysChange(e.target.value)}
                        placeholder="จำนวน"
                        className="w-16 px-2 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-semibold text-center text-gray-800 outline-none focus:ring-2 focus:ring-amber-400 tabular-nums"
                    />
                    <span className="text-xs text-gray-600">วัน</span>
                </div>

                <div className="flex items-center gap-1.5 flex-1 min-w-[170px]">
                    <label className="text-xs font-medium text-gray-600 shrink-0">{label}</label>
                    <input
                        type="date"
                        value={value}
                        onChange={(e) => handleDatePickerChange(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-800 outline-none focus:ring-2 focus:ring-amber-400"
                    />
                </div>
            </div>
        </div>
    );
}
